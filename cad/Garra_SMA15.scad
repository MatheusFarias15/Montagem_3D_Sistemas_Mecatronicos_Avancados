// Montagem conceitual em mm, editável no OpenSCAD.
// curso = 0 totalmente aberta (90 mm), 30 totalmente fechada (30 mm).
// curso = 5 para a peça de 80 mm medidos entre as duas faces de TPU.
curso = 0; // [0:0.1:30]
vista = "montagem"; // [montagem,placa,suporte,flange,carro,TPU]
peca_amostra = false;
passo_fuso = 2;
passo_furo_motor = 31; // hipótese de montagem: verificar empenho e ficha específica
diametro_piloto = 22.4; // hipótese: confirmar ressalto do NEMA16 selecionado
$fn = 48;

module centrado(l, w, h) { cube([l,w,h], center=true); }
module axial(x, y, z, l, d) {
    translate([x,y,z]) rotate([0,90,0]) cylinder(h=l,d=d,center=true);
}

module placa() {
    difference() {
        translate([0,0,2.5]) centrado(212,64,5);
        for (x=[-98,-82,82,98], y=[-24,24]) translate([x,y,-1]) cylinder(h=7,d=3.4);
    }
}

module suporte() {
    difference() {
        translate([0,0,17]) centrado(10,60,24);
        for (y=[-20,20]) axial(0,y,18,11,8.2);
        axial(0,0,18,11,16.15);  // assento nominal rolamento 8 × 16 × 5 mm
        for (y=[-24,24]) translate([0,y,4]) cylinder(h=7,d=3.4);
    }
}

module flange() {
    difference() {
        translate([0,0,19.5]) centrado(5,48,39);
        axial(0,0,18,6,diametro_piloto);
        for (y=[-1,1], z=[-1,1])
            axial(0,y*passo_furo_motor/2,18+z*passo_furo_motor/2,6,3.5);
    }
}

module carro() {
    difference() {
        union() {
            translate([0,0,18]) centrado(20,52,18);
            translate([0,0,38]) centrado(20,29,40);
        }
        axial(0,0,18,21,10.4);
        axial(-5.5,0,18,9.5,14.2); // sede da porca: dimensionar com a peça comprada
        for (y=[-20,20]) axial(0,y,18,21,12.1); // alojamentos para buchas OD 12 mm
        for (z=[38,50]) axial(0,0,z,21,3.2);
    }
}

module tpu() {
    difference() {
        translate([0,0,44]) centrado(2,29,27);
        for (z=[38,50]) axial(0,0,z,3,3.1);
    }
}

module fuso() {
    axial(0,0,18,211,8);
    // Duas roscas opostas de avanço p. Hélix abaixo representa a mão, sem perfil de fabricação.
    for (hand=[-1,1]) translate([hand*43,0,18]) rotate([0,90,0])
        translate([0,0,-38]) linear_extrude(height=76,twist=hand*360*76/passo_fuso,slices=450)
            translate([3.95,0]) circle(r=.22,$fn=5);
}

module montagem() {
    assert(curso>=0 && curso<=30, "O curso deve estar entre 0 e 30 mm.");
    color("#334A5E") placa();
    for (x=[-89,89]) color("#526A7A") translate([x,0,0]) suporte();
    for (y=[-20,20]) color("#D5DEE5") axial(0,y,18,184,8);
    color("#DDB15E") fuso();
    color("#A3AAB1") axial(103,0,18,16,15);
    color("#526A7A") translate([114,0,0]) flange();
    color("#25334A") translate([134,0,18]) centrado(35,39,39);
    color("#A4AFBA") translate([117,0,18]) centrado(3,39,39);
    for (lado=[-1,1]) {
        color("#217E89") translate([lado*(57-curso),0,0])
            if (lado==1) carro(); else mirror([1,0,0]) carro();
        color("#DE864E") translate([lado*(46-curso),0,0]) tpu();
    }
    // Chave de referência montada na abertura do carro esquerdo.
    color("#E7AE63") translate([-76,22,28]) centrado(13,7,5);
    if (peca_amostra) %translate([0,0,64]) centrado(80,120,40);
}

if (vista=="placa") placa();
else if (vista=="suporte") suporte();
else if (vista=="flange") flange();
else if (vista=="carro") carro();
else if (vista=="TPU") tpu();
else montagem();
