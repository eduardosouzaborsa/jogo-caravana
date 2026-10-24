# Forge & Forward (Jogo da Caravana)

Jogo cooperativo 3D em primeira pessoa de escolta e sobrevivencia medieval. Os jogadores acompanham e protegem uma caravana em movimento contra hordas de inimigos, coletam sucata de metal de monstros derrotados, forjam novas armas e reparam a carroca em uma bigorna acoplada ao veiculo.

---

## Funcionalidades

- **Multiplayer Cooperativo:** Sincronizacao em tempo real via WebSockets com fisica autoritativa no servidor e predicao/reconciliacao no cliente.
- **Defesa de Caravana:** A carroca avanca continuamente pela trilha da floresta. O objetivo do grupo e mante-la viva contra ataques constantes.
- **Sistema de Ondas e Respiros:** Progressao continua com variacao dinamica entre momentos de combate intenso e brechas para forja e preparacao.
- **Inimigos Diversificados:**
  - Goblins (rapidos e frageis)
  - Bandidos (equilibrados)
  - Orcs Brutais (resistentes e lentos)
  - Arqueiros (ataques a distancia com trajetoria balistica)
  - Lanceiros (alcance estendido frontal)
  - Ogros / Chefes de Horda
- **Sistema de Forja na Carroca:**
  - Minigame ritmico na bigorna traseira da carroca para forjar espadas com durabilidade aprimorada ou consertar a estrutura da carroca.
  - Suporte de espadas na lateral esquerda da carroca para armazenamento e retirada rapida pela equipe.
- **Audio Procedural:** Efeitos sonoros gerados dinamicamente via Web Audio API, sem necessidade de carregar arquivos de midia externos.

---

## Controles

- **W, A, S, D:** Movimentacao do heroi
- **Shift:** Correr
- **Espaco:** Pular
- **Mouse:** Olhar / Mirar (clique na tela para travar o cursor)
- **Botao Esquerdo do Mouse:** Atacar
- **E:** Interagir (usar a bigorna na traseira ou pegar espada no suporte lateral)
- **Esc:** Menu de configuracoes / Pausa

---

## Arquitetura do Projeto

O projeto e estruturado como um monorepo com npm workspaces:

- `packages/shared`: Tipos TypeScript compartilhados, constantes balanceadas, funcoes de colisao, calculo de posicoes da carroca e pacotes de rede.
- `apps/server`: Servidor em Node.js com WebSockets (`ws`), simulacao do mundo a 20 ticks por segundo, gestao de salas, IA de inimigos e colisao autoritativa.
- `apps/client`: Cliente web em Three.js, integracao com Rapier 3D para fisica local, renderizador grafico, HUD interativo e minigame de forja.

---

## Como Executar

### Pre-requisitos

- Node.js (versao 18 ou superior)
- npm (versao 9 ou superior)

### Instalacao

```bash
npm install
```

### Modo de Desenvolvimento

Execute o servidor e o cliente simultaneamente:

```bash
npm run dev
```

Acesse no navegador:
- Cliente: `http://localhost:5173`
- Para jogar em multijogador local, abra outra aba ou janela com a mesma URL (incluindo o hash `#room-xxxx`).

### Verificacao de Tipos

```bash
npm run typecheck
```

### Build de Producao

```bash
npm run build
```
