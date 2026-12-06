# Reconstrução virtual no UR Studio

Referências: EX-12, p. 1–3; SMA-12, exemplo resolvido; [guias do UR Studio](https://docs.universal-robots.com/ur-studio/user-guides.html). A execução entregue é o simulador local; valide novamente as posições e as trajetórias no controlador virtual da UR.

1. Monte um UR5e com base paralela ao piso, pedestal de 720 mm e deslocamento de +40 mm em X em relação ao zero da célula. Use os retângulos em `layout.json` para posicionar os dispositivos. Seus cantos estão em metros no zero da célula, com Z = 0 no flange de montagem do robô.
2. Acrescente a ventosa Ø32 mm e selecione **Import Workpiece Model**. Use `cad/Carcaca_UR_Studio.glb` (m, Z para cima, conforme a [documentação de importação](https://docs.universal-robots.com/ur-studio/subpages/import_3Dmodels.html)). Confirme a extensão 120 × 80 × 40 mm e a orientação da face superior. Vincule a saída à interação `endEffectorOn` da ferramenta. Os GLBs padrão e o STL servem a visualizadores e ferramentas de CAD.
3. Registre o TCP `p[0,0,0.085,0,0,0]` no flange. Hipóteses de carga: ferramenta vazia 0,45 kg, CoG (0,0,45) mm; carregada 0,80 kg, CoG (0,0,71,25) mm. CoG medido a partir do flange na direção do eixo da ferramenta. Confirme o CoG real e a inércia antes de uso físico.
4. Configure as entradas padrão DI0 (presença) e DI1 (resultado após inspeção) e a saída padrão DO0 (válvula de vácuo). A espera em P1 se dá em P1A, a aproximação de P1. Para a demo, altere DI1 antes da leitura em P2. O valor 0 significa NOK apenas ao final da inspeção. Em linha, integraria um sinal dedicado de resultado válido.
5. Ensine as poses com a referência Base da instalação. Use as linhas C de `../evidencias/poses.csv`; divida mm por 1000 para URScript. Os valores RX, RY, RZ formam um vetor de rotação em radianos. A coluna das juntas traz a solução nominal escolhida em graus. Use uma configuração de juntas equivalente e revise o caminho; a calibração do robô modifica as soluções. Na referência Ferramenta, a aproximação é +50 mm em Z da ferramenta e o afastamento é −50 mm em Z. A ferramenta aponta para −Z da Base.
6. Monte a árvore a seguir. Em Joint Move use a = 2,70 rad/s² e v = 1,52 rad/s na configuração C. Em Linear Move, a = 0,75 m/s², v = 0,16 m/s e r = 0 nos pontos de parada. Se a versão do PolyScope X expuser MoveP via nó de script, coloque-o entre P2e e P2, via P2m com r = 0,012 m. Valide a disponibilidade do nó e as transições na documentação da versão. O arredondamento local é uma aproximação quadrática e a passagem de processo tem velocidade idealizada de 0,145 m/s.

```text
Antes do loop
  Definir TCP e carga vazia
  Set DO0 = 0; n_ok = 0; n_nok = 0
  MoveJ Home → P1A

Loop enquanto n_ok < 6
  Wait DI0 = 1 em P1A
  MoveL P1; Set DO0 = 1; Wait 0,30 s; carga carregada
  MoveL P1A; MoveJ P2eA; MoveL P2e
  MoveP P2m → P2; Wait 0,35 s
  Ler DI1; MoveL P2A
  If DI1 = 1
    i = n_ok; coluna = i % 3; linha = floor(i / 3)
    P3 = P3.1 + [0,140×coluna; 0,100×linha; 0] m em Base
    MoveJ P3A; MoveL P3; DO0 = 0; Wait 0,30 s; carga vazia
    n_ok += 1; MoveL P3A
  Else
    MoveJ P4A; MoveL P4; DO0 = 0; Wait 0,30 s; carga vazia
    n_nok += 1; MoveL P4A
  MoveJ P1A
Fim após a sexta aprovada; aguardar troca e novo lote.
```

No local, o relógio de cada peça parte do início da espera de 0,50 s e termina no retorno a P1A. O arranque em Home, a prova de ausência de 2 s e a troca do palete estão fora da média. Para confirmar a lógica, programe a ordem `AUSENTE → OK → NOK → OK → OK → NOK → OK → OK → OK → OK`. A última entrada excedente deve permanecer bloqueada. No UR Studio, compare as mesmas rodadas A/B/C com a tabela `ciclos.csv`, guarde os registros de juntas e colisões e confira a leitura dos sensores em cada rota.
