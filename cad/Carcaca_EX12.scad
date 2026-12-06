// Carcaça do EX-12. Eixos da peça em mm. z = 0 na borda inferior.
// Atribua massa e centro de gravidade no simulador ao importar a casca STL/GLB.
$fn = 64;
comprimento = 120;
largura = 80;
altura = 40;
raio = 6;
parede = 2.5;

module retangulo_redondo(l, w, r) {
    hull() for (x = [-1,1], y = [-1,1])
        translate([x*(l/2-r), y*(w/2-r)]) circle(r=r);
}

module carcaca() {
    difference() {
        linear_extrude(height=altura) retangulo_redondo(comprimento, largura, raio);
        translate([0,0,-0.01]) linear_extrude(height=altura-parede+0.01)
            retangulo_redondo(comprimento-2*parede, largura-2*parede, raio-parede);
    }
    for (x = [-48,48], y = [-28,28]) {
        translate([x,y,6]) difference() {
            cylinder(h=altura-6, d=7.5);
            translate([0,0,-0.01]) cylinder(h=altura-parede-6+0.01, d=2.7);
        }
    }
}

carcaca();
