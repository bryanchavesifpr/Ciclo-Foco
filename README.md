# CicloFoco

Extensão para Google Chrome (Manifest V3) criada para manter o foco nos estudos, limitando o tempo em sites e seções específicas que causam distração.

## Funcionalidades

- **Bloqueio por tempo e reaberturas:** exibe um aviso centralizado após atingir o limite de tempo ou abrir o site várias vezes em uma janela curta.
- **Ciclos extras configuráveis:** permite estender o tempo por alguns minutos, bloqueando definitivamente após atingir o limite de ciclos.
- **Bloqueio por caminho específico:** bloqueia apenas abas de distração como `youtube.com/shorts` ou `instagram.com/reels`, mantendo o restante do site liberado para aulas.
- **Contador no ícone (Badge):** mostra os minutos e segundos restantes diretamente no ícone da extensão.
- **Modo Estrito:** exige contagem regressiva de 15 segundos ou digitação de frase de confirmação para remover sites ou resetar contadores durante um bloqueio.
- **Horário de funcionamento:** ativa os bloqueios automaticamente apenas nos dias e horários definidos.

## Como instalar no Chrome (ou Edge / Brave)

1. Clique no botão verde **Code** no topo desta página e selecione **Download ZIP** (ou baixe o `.zip` na aba **Releases**).
2. Extraia o arquivo `.zip` em uma pasta permanente no seu computador (ex.: `Documentos/CicloFoco`). **Não apague essa pasta depois**, pois o navegador lê os arquivos diretamente dela.
3. Abra o navegador e acesse `chrome://extensions`.
4. Ative a chave **Modo do desenvolvedor** no canto superior direito.
5. Clique em **Carregar sem compactação** (no canto superior esquerdo) e selecione a pasta extraída onde está o arquivo `manifest.json`.
6. Clique no ícone de quebra-cabeça na barra do navegador e fixe o **CicloFoco** para acompanhar o contador.
