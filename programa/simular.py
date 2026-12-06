"""Recalcula a célula nominal e os logs que alimentam a visualização offline.

Uso: python programa/simular.py (Python 3.10+ e numpy).
Os parâmetros vêm de layout.json. Distâncias internas em m e ângulos em rad.
"""

from itertools import combinations
from pathlib import Path
import csv
import json
import math

import numpy as np


ROOT = Path(__file__).resolve().parents[1]
LAYOUT = json.loads((ROOT / 'programa/layout.json').read_text(encoding='utf-8'))
DH_UR5E = [[0, .1625, math.pi / 2], [-.425, 0, 0], [-.3922, 0, 0],
           [0, .1333, math.pi / 2], [0, .0997, -math.pi / 2], [0, .0996, 0]]
DH_UR10E = [[0, .1807, math.pi / 2], [-.6127, 0, 0], [-.57155, 0, 0],
            [0, .17415, math.pi / 2], [0, .11985, -math.pi / 2], [0, .11655, 0]]
TCP = LAYOUT['tcp']
DOWN = np.diag([1, -1, -1])
BOXES = [(name, np.array(lo), np.array(hi)) for name, lo, hi in LAYOUT['obstaculos']]
PIECE = np.array(LAYOUT['peca']) / 2
LINK_RADII = np.array([.071, .055, .046, .044, .039, .036, .017])
SELF_PAIRS = [(a, b) for a, b in combinations(range(7), 2) if b-a >= 3]
U = np.linspace(0, 1, 21)[:, None]
LIMITS = np.deg2rad([360,360,160,360,360,360])
FRAME_STEP = .045
SINGULAR_MIN = .035
PENETRATION_TOL = .001


def kinematics(q, dh=DH_UR5E, base=(0, 0, 0)):
    pose = np.eye(4)
    pose[:3, 3] = base
    origins, axes = [pose[:3, 3].copy()], []
    for theta, (a, d, alpha) in zip(q, dh):
        axes.append(pose[:3, 2].copy())
        c, s = math.cos(theta), math.sin(theta)
        ca, sa = math.cos(alpha), math.sin(alpha)
        pose = pose @ np.array([[c, -s * ca, s * sa, a * c],
                               [s, c * ca, -c * sa, a * s],
                               [0, sa, ca, d], [0, 0, 0, 1]])
        origins.append(pose[:3, 3].copy())
    rotation = pose[:3, :3]
    tcp = pose[:3, 3] + TCP * rotation[:, 2]
    jacobian = np.vstack((np.cross(axes, tcp - np.array(origins[:6])).T, np.array(axes).T))
    jacobian[3:, :] *= .30
    return tcp, rotation, np.array(origins + [tcp]), jacobian


def ik(target, seed, base, dh=DH_UR5E):
    q = np.array(seed, dtype=float)
    for _ in range(100):
        tcp, rotation, _, jac = kinematics(q, dh, base)
        error_position = target - tcp
        error_rotation = .5 * np.cross(rotation.T, DOWN.T).sum(axis=0)
        if (np.linalg.norm(error_position) < 0.000018 and
                np.max(np.abs(rotation - DOWN)) < .00012):
            return q
        error = np.r_[error_position, .30 * error_rotation]
        dq = jac.T @ np.linalg.solve(jac @ jac.T + .00005 * np.eye(6), error)
        q += np.clip(dq, -.35, .35)
    raise ValueError(f'IK não convergiu em {target.round(4)}')


def points():
    result = {name: np.array(point) for name, point in LAYOUT['pontos'].items() if name != 'P3'}
    dx, dy = LAYOUT['passo_palete']
    for index in range(6):
        row, col = divmod(index, 3)
        result[f'P3.{index+1}'] = np.array(LAYOUT['pontos']['P3']) + [col*dx, row*dy, 0]
    for name in ['P1', 'P2e', 'P2', *[f'P3.{i}' for i in range(1, 7)], 'P4']:
        result[f'{name}A'] = result[name] + [0, 0, LAYOUT['recuo']]
    return result


POINTS = points()


def solve_points(base, dh=DH_UR5E):
    seeds = np.deg2rad([[145, -105, 107, -94, -90, 45],
                       [155, -80, 95, -96, 90, 48],
                       [-25, -95, -105, -65, 90, 45],
                       [160, -145, 90, -35, -90, 60],
                       [140, -145, -60, 65, 90, 60],
                       [-30, -135, 100, -45, -90, 45]])
    options = []
    for seed in seeds:
        try:
            home = ik(POINTS['Home'], seed, base, dh)
            pose = {name: ik(target, home, base, dh) for name, target in POINTS.items()}
            limits = LIMITS if dh is DH_UR5E else np.full(6, 2*math.pi)
            if any(np.any(np.abs(q) > limits) for q in pose.values()):
                continue
            max_turn = max(np.max(np.abs(q - home)) for q in pose.values())
            if not any(np.linalg.norm(pose['Home'] - other['Home']) < .01 for _, other in options):
                options.append((max_turn, pose))
        except ValueError:
            continue
    return [solution for _, solution in sorted(options, key=lambda candidate: candidate[0])]


def travel(distance, vmax, acceleration):
    """Retorna duração e interpolador normalizado com repouso nas extremidades."""
    if distance < 1e-9:
        return 0., lambda _: 1.
    ramp = min(vmax / acceleration, math.sqrt(distance / acceleration))
    speed = acceleration * ramp
    duration = distance / speed + ramp

    def fraction(time):
        if time < ramp:
            return .5*acceleration*time*time/distance
        if time > duration-ramp:
            return 1 - .5*acceleration*(duration-time)**2/distance
        return (speed*time - .5*speed*ramp)/distance

    return duration, fraction


def process_path(radius):
    a, mid, end = (POINTS[name] for name in ('P2e', 'P2m', 'P2'))
    if radius == 0:
        return np.array([a, mid, end])
    before = mid + (a-mid) * radius / np.linalg.norm(a-mid)
    after = mid + (end-mid) * radius / np.linalg.norm(end-mid)
    arc = [(1-u)**2*before + 2*u*(1-u)*mid + u*u*after for u in np.linspace(0, 1, 25)]
    return np.array([a, *arc, end])


class Simulation:
    def __init__(self, config, joints, checked=True):
        self.config = config
        self.base = np.array(config['base'])
        self.joints = joints
        self.q = joints['Home']
        self.frames, self.events, self.cycles = [], [], []
        self.issues = {}
        self.min_clearance = math.inf
        self.min_singular = math.inf
        self.max_angle = 0.
        self.max_elbow = 0.
        self.min_limits = math.inf
        self.max_r = 0.
        self.max_joint_speed = 0.
        self.last_frame = None
        self.time = 0.
        self.have_part = False
        self.attached = False
        self.di1 = None
        self.vacuum = False
        self.slots = 0
        self.rejected = 0
        self.stage = ''
        self.check = checked
        self.event('Home', 'Posição inicial')
        self.frame(0., self.q)

    def event(self, stage, message):
        self.stage = stage
        self.events.append([round(self.time, 4), stage, message])

    def frame(self, time, q):
        tcp, rotation, chain, jac = kinematics(q, base=self.base)
        if self.check:
            self.inspect(time, tcp, rotation, chain, jac, q)
        piece = np.column_stack((rotation, tcp)).ravel().round(5).tolist() if self.attached else None
        self.frames.append([round(time, 4), chain.round(5).ravel().tolist(), piece,
                            self.slots, self.rejected, int(self.have_part), self.di1,
                            int(self.vacuum), self.stage])

    def issue(self, kind, feature, time):
        key = (kind, feature, self.stage)
        if key not in self.issues:
            self.issues[key] = [kind, feature, self.stage, round(time, 4), 0]
        self.issues[key][-1] += 1

    def inspect(self, time, tcp, rotation, chain, jac, q):
        sig = float(np.linalg.svd(jac, compute_uv=False)[-1])
        self.min_singular = min(self.min_singular, sig)
        self.max_angle = max(self.max_angle, float(np.max(np.abs(q))))
        self.max_elbow = max(self.max_elbow, float(abs(q[2])))
        self.min_limits = min(self.min_limits, float(np.min(LIMITS - np.abs(q))))
        self.max_r = max(self.max_r, float(np.linalg.norm(tcp - self.base)))
        if self.last_frame and time - self.last_frame[0] > .002:
            speed = np.max(np.abs(q - self.last_frame[1])) / (time - self.last_frame[0])
            self.max_joint_speed = max(self.max_joint_speed, float(speed))
        self.last_frame = (time, q.copy())
        if sig < SINGULAR_MIN:
            self.issue('singularidade', 'Jacobiano', time)
        if np.any(np.abs(q) > LIMITS):
            self.issue('juntas', '±160° no cotovelo, ±360° nas demais', time)

        obstacles = BOXES + [('Pedestal', self.base + [-.11,-.11,-.72],
                              self.base + [.11,.11,-.001])]
        for slot in range(self.slots):
            center = POINTS[f'P3.{slot+1}'] - [0, 0, PIECE[2]]
            obstacles.append((f'Peça {slot+1}', center - PIECE, center + PIECE))
        if self.have_part:
            center = POINTS['P1'] - [0, 0, PIECE[2]]
            obstacles.append(('Peça na esteira', center - PIECE, center + PIECE))

        starts = chain[:-1]
        delta = np.diff(chain, axis=0)
        segments = starts[:,None,:] + delta[:,None,:]*U[None,:,:]
        padding = np.linalg.norm(delta, axis=1) / (2*(len(U)-1))
        for lo_index, hi_index in SELF_PAIRS:
            distances = segments[lo_index,:,None,:] - segments[hi_index,None,:,:]
            clearance = (np.sqrt(np.min(np.sum(distances**2, axis=2))) - LINK_RADII[lo_index]
                         - LINK_RADII[hi_index] - padding[lo_index] - padding[hi_index])
            self.min_clearance = min(self.min_clearance, clearance)
            if clearance < -PENETRATION_TOL:
                self.issue('autocolisão', f'Elos {lo_index+1}/{hi_index+1}', time)

        for name, lo, hi in obstacles:
            distances = np.maximum(np.maximum(lo - segments, segments - hi), 0.)
            clearances = np.sqrt(np.min(np.sum(distances**2, axis=2), axis=1)) - LINK_RADII - padding
            if name == 'Pedestal':
                clearances[0] = math.inf  # contato da base com o pedestal
            if (name.startswith('Peça') and
                    np.linalg.norm((lo+hi)[:2]/2-tcp[:2]) < .003 and abs(hi[2]-tcp[2]) < .026):
                clearances[6] = math.inf  # contato intencional ventosa–peça na coleta/soltura
            min_link = int(np.argmin(clearances))
            self.min_clearance = min(self.min_clearance, float(clearances[min_link]))
            if clearances[min_link] < -PENETRATION_TOL:
                self.issue('colisão', f'Elo {min_link+1} × {name}', time)

        if self.attached:
            center = tcp + rotation[:,2]*PIECE[2]
            half = np.abs(rotation) @ PIECE
            for name, lo, hi in obstacles:
                overlap = np.minimum(hi, center+half) - np.maximum(lo, center-half)
                if np.all(overlap > PENETRATION_TOL):
                    self.issue('colisão', f'Peça transportada × {name}', time)

    def hold(self, duration, stage, message):
        self.event(stage, message)
        self.frame(self.time, self.q)
        self.time += duration
        self.frame(self.time, self.q)

    def move(self, mode, target):
        config = self.config
        self.event(f'{mode} {target}', f'Trajetória com destino {target}')
        begin, _, _, _ = kinematics(self.q, base=self.base)
        if mode == 'MoveJ':
            start_q = self.q.copy()
            delta_q = self.joints[target] - start_q
            duration, interpolate = travel(np.max(np.abs(delta_q)), config['vj'], config['aj'])

            def q_at(time):
                return start_q + interpolate(time) * delta_q

        elif mode == 'MoveL':
            end = POINTS[target]
            duration, interpolate = travel(np.linalg.norm(end-begin), config['vl'], config['al'])

            def q_at(time):
                return ik(begin + interpolate(time)*(end-begin), self.q, self.base)

        elif mode == 'MoveP':
            path = process_path(config['raio'])
            cumulative = np.r_[0, np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))]
            duration = cumulative[-1] / config['vp']

            def q_at(time):
                at = time * config['vp']
                position = np.array([np.interp(at, cumulative, path[:, axis]) for axis in range(3)])
                return ik(position, self.q, self.base)

        else:
            raise ValueError(mode)

        steps = max(2, math.ceil(duration/FRAME_STEP))
        for local in np.linspace(0, duration, steps+1)[1:]:
            self.q = q_at(local)
            self.frame(self.time+local, self.q)
        self.time += duration

    def run(self, lot):
        self.move('MoveJ', 'P1A')
        for outcome in lot:
            if self.slots == 6:
                self.event('Fim', 'Palete cheio. Próxima peça bloqueada.')
                self.frame(self.time, self.q)
                break
            if outcome == 'AUSENTE':
                self.hold(2, 'Espera DI0', 'DI0=0. Ventosa desligada e sem coleta.')
                continue
            start = self.time
            self.di1 = None
            self.hold(LAYOUT['espera_peca'], 'Espera DI0', 'DI0=0. Aguardando chegada.')
            self.have_part = True
            self.event('Peça em P1', 'DI0=1. Presença na esteira.')
            self.frame(self.time, self.q)
            self.move('MoveL', 'P1')
            self.vacuum = True
            self.hold(LAYOUT['espera_vacuo'], 'Vácuo ON', 'DO0=1. Aguardar 0,30 s.')
            self.have_part = False
            self.attached = True
            self.move('MoveL', 'P1A')
            self.move('MoveJ', 'P2eA')
            self.move('MoveL', 'P2e')
            self.move('MoveP', 'P2')
            self.hold(LAYOUT['espera_inspecao'], 'Inspeção', 'Janela de estabilização de 0,35 s.')
            self.di1 = int(outcome == 'OK')
            target = f'P3.{self.slots+1}' if self.di1 else 'P4'
            self.event('Resultado', f'DI1={self.di1}. {outcome} → {target}.')
            self.frame(self.time, self.q)
            self.move('MoveL', 'P2A')
            self.move('MoveJ', target+'A')
            self.move('MoveL', target)
            self.vacuum = False
            self.hold(LAYOUT['espera_vacuo'], 'Vácuo OFF', 'DO0=0. Aguardar 0,30 s.')
            self.attached = False
            if self.di1:
                self.slots += 1
            else:
                self.rejected += 1
            self.event('Depósito', f'{outcome}. {self.slots}/6 no palete e {self.rejected} no refugo.')
            self.frame(self.time, self.q)
            self.move('MoveL', target+'A')
            self.move('MoveJ', 'P1A')
            self.cycles.append([len(self.cycles)+1, outcome, target, round(self.time-start, 4)])

        return self

    def metrics(self):
        ok = [x[-1] for x in self.cycles if x[1] == 'OK']
        nok = [x[-1] for x in self.cycles if x[1] == 'NOK']
        passed = (self.slots == 6 and self.rejected == 2 and self.events[-1][1] == 'Fim' and
                  len(self.cycles) == 8 and not self.vacuum and
                  self.occupied_in_order() and not self.issues)
        return {'config': self.config['id'], 'ok_media_s': round(np.mean(ok), 3),
                'ok_max_s': round(max(ok), 3), 'nok_media_s': round(np.mean(nok), 3),
                'nok_max_s': round(max(nok), 3),
                'capacidade_pecas_h': round(3600*len(self.cycles)/sum(ok+nok), 1),
                'folga_elos_mm': round(1000*self.min_clearance, 2),
                'sigma_min_m': round(self.min_singular, 5),
                'angulo_max_deg': round(math.degrees(self.max_angle), 2),
                'cotovelo_max_deg': round(math.degrees(self.max_elbow), 2),
                'margem_juntas_deg': round(math.degrees(self.min_limits), 2),
                'pico_juntas_rad_s': round(self.max_joint_speed, 3),
                'raio_tcp_mm': round(1000*self.max_r, 2),
                'amostras': len(self.frames), 'palete': self.slots, 'refugo': self.rejected,
                'terminou': self.events[-1][1] == 'Fim', 'passou': passed,
                'ocorrencias': list(self.issues.values())}

    def occupied_in_order(self):
        return [cycle[2] for cycle in self.cycles if cycle[1] == 'OK'] == [f'P3.{i}' for i in range(1,7)]


def write_csv(name, headers, rows):
    with (ROOT / 'evidencias' / name).open('w', encoding='utf-8-sig', newline='') as stream:
        writer = csv.writer(stream, delimiter=';')
        writer.writerow(headers)
        writer.writerows(rows)


def main():
    metrics, simulations, elapsed, cartesian, branches = [], {}, [], [], []
    for config in LAYOUT['configuracoes']:
        solutions = solve_points(config['base'])
        if not solutions:
            raise RuntimeError(f'Sem ramo IK para {config["id"]}')
        chosen = None
        for joints in solutions:
            trial = Simulation(config, joints).run(LAYOUT['lote'])
            result = trial.metrics()
            branches.append(result)
            print(config['id'], json.dumps(result, ensure_ascii=False), flush=True)
            if chosen is None or sum(issue[-1] for issue in trial.issues.values()) < sum(issue[-1] for issue in chosen.issues.values()):
                chosen = trial
            if not trial.issues:
                break
        metrics.append(chosen.metrics())
        elapsed.extend([[config['id'], *row] for row in chosen.cycles])
        for name, q in chosen.joints.items():
            local = POINTS[name] - chosen.base
            lst = [config['id'], name, *[round(x*1000,2) for x in local], math.pi, 0, 0]
            cartesian.append([*lst, *np.rad2deg(q).round(3).tolist()])
        simulations[config['id']] = {'frames': chosen.frames, 'events': chosen.events,
                                     'cycles': chosen.cycles, 'duration': round(chosen.time, 4)}
        write_csv(f'eventos_{config["id"]}.csv', ['t_s','estado','evento'], chosen.events)

    candidates = [x for x in metrics if x['passou'] and x['ok_max_s'] <= 12 and x['nok_max_s'] <= 12]
    passing = [x for x in metrics if x['passou']]
    selected = max(candidates or passing or metrics, key=lambda x:x['capacidade_pecas_h'])['config']
    base = next(config['base'] for config in LAYOUT['configuracoes'] if config['id'] == selected)
    solutions10 = solve_points(base, DH_UR10E)
    comparison = {'UR10e_pontos_ik': len(POINTS) if solutions10 else 0, 'total_pontos': len(POINTS)}

    payload = {'layout': LAYOUT, 'selected': selected, 'metrics': metrics, 'comparison': comparison, 'branches': branches,
               'points': {name: point.tolist() for name,point in POINTS.items()}, 'runs': simulations}
    out = ROOT / 'evidencias'
    (out/'simulacao.json').write_text(json.dumps(payload,separators=(',',':'),ensure_ascii=False),encoding='utf-8')
    write_csv('ciclos.csv',['config','ciclo','rota','destino','tempo_s'],elapsed)
    write_csv('poses.csv',['config','ponto','X_mm','Y_mm','Z_mm','RX_rad','RY_rad','RZ_rad',
                          'J1_graus','J2_graus','J3_graus','J4_graus','J5_graus','J6_graus'],cartesian)
    print('Selecionada', selected, 'Comparação', comparison, flush=True)


if __name__ == '__main__':
    main()
