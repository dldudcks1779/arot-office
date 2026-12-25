# Habilidades

Uma habilidade é um conjunto de instruções de trabalho para a IA. Registe uma vez algo que faz sempre — os passos para organizar notas de reunião, o tom de um relatório, os pontos a verificar todas as vezes — e poderá chamá-la no painel de IA, ou a IA usa-a por iniciativa própria quando for útil. Uma habilidade é uma pasta com um ficheiro `SKILL.md` num formato aberto, por isso uma habilidade criada no GenOffice também funciona tal como está no Claude Code ou no Codex.

## Ativar e desativar habilidades

**Configurações ▸ Habilidades** lista as habilidades deste PC, agrupadas pela origem. Cada habilidade aparece pelo nome, como nos agentes de programação. Use a caixa de pesquisa no topo para encontrar uma por nome ou descrição. Uma habilidade sua que tem título mostra esse título nesta lista, na lista de `/` e nos chips, com o nome em letras pequenas ao lado. Também é possível pesquisar pelo título. Um nome criado pelo aplicativo (`skill-…`) não aparece ao lado do título.

| Origem                             | O que contém                                                | No início   |
| ---------------------------------- | ----------------------------------------------------------- | ----------- |
| **Integradas**                     | As habilidades que vêm com o GenOffice                      | Ativadas    |
| **Minhas habilidades**             | Habilidades que adicionou ou criou (`~/.ieumoffice/skills`) | Ativadas    |
| **Pasta de habilidades do Claude** | As habilidades em `~/.claude/skills`                        | Desativadas |
| **Plugins do Claude**              | As habilidades dos plugins do Claude instalados             | Desativadas |
| **Pasta de habilidades do Codex**  | As habilidades em `~/.agents/skills`                        | Desativadas |

- O interruptor ativa ou desativa uma habilidade. A mesma configuração vale para o painel de IA de todos os editores, para o Ask AI do Início e para a janela do agente.
- Para uma habilidade ativada, escolha **A IA decide** ou **Só quando chamada**. No início fica em A IA decide. Com Só quando chamada, a habilidade só é usada quando a chama. Numa habilidade desativada esta escolha continua visível, esbatida, para a poder definir antes de voltar a ativá-la.
- Habilidades de origens diferentes podem ter o mesmo nome. O rótulo de origem em cada linha distingue-as. Quando duas habilidades de mesmo nome estão ativadas, só uma aparece na lista `/` e é usada: a primeira na ordem Minhas habilidades, Integradas, Pasta de habilidades do Claude, Pasta de habilidades do Codex, Plugins do Claude. A linha da outra informa qual habilidade é usada no lugar dela.
- O menu de mais opções tem **Ver conteúdo**, **Editar** (só minhas habilidades), **Exportar (zip)** (só minhas habilidades) e **Abrir pasta**. As habilidades integradas não têm **Abrir pasta**. **Onde é usada** abre direto o lugar onde se escolhem os editores em que a habilidade é usada.
- Minhas habilidades ficam na pasta `~/.ieumoffice/skills`. No Windows é `C:\Users\<nome de usuário>\.ieumoffice\skills`. **Abrir pasta**, no menu de mais opções, abre a pasta da habilidade.
- **Mover para a lixeira** envia uma das minhas habilidades para a reciclagem do sistema, de onde a pode restaurar. Se uma habilidade com o mesmo nome de outra origem estiver desativada, a confirmação mostra uma caixa marcada para voltar a ativá-la. Desmarque-a para a deixar desativada.
- Uma habilidade integrada é ocultada em vez de removida: escolha **Ocultar**. **Mostrar de novo**, no fim da lista, traz a habilidade de volta tal como era no início.
- Para alterar uma habilidade integrada ou de outro programa, escolha **Copiar para minhas habilidades**. A cópia aparece em minhas habilidades e a original é desativada.
- Ao exportar uma habilidade com modelo, o documento de modelo também vai no zip. Verifique se o documento não contém informações pessoais antes de exportar.
- **Exportar várias**, no topo da página, coloca as habilidades que marcar num único ficheiro zip, com uma pasta por habilidade. Quem recebe o zip adiciona-o da mesma forma que qualquer zip de habilidade e pode escolher quais das suas habilidades instalar.

## Adicionar uma habilidade

1. Em **Configurações ▸ Habilidades**, clique em **Adicionar**.
2. Escolha **De uma pasta**, **De um arquivo zip**, **De um texto colado** ou **De um link do GitHub**. Para texto colado, cole o `SKILL.md` inteiro, a partir da primeira linha `---`, e clique em **Pré-visualizar**. Para o GitHub, escreva o endereço de um repositório público, `owner/repo` ou a página de uma habilidade no skills.sh e clique em **Buscar**.
3. Reveja na pré-visualização as habilidades encontradas. Ela mostra o número e o tamanho dos ficheiros, se há scripts, os endereços web citados no texto, o ficheiro de licença e as linhas para ler antes de instalar. **Ver conteúdo**, por baixo de uma habilidade, abre o texto do `SKILL.md` e os ficheiros de texto para os ler antes de instalar.
4. Marque só as habilidades que quer instalar e clique em **Instalar**. As habilidades instaladas já começam ativadas.

Por baixo da pré-visualização aparece sempre: «Instale habilidades somente de fontes confiáveis. Uma habilidade dá instruções à IA e, na janela do agente, pode executar scripts.» Leia uma habilidade de origem desconhecida antes de a instalar.

- Se minhas habilidades já tiver uma com o mesmo nome, escolha **Substituir** ou **Pular** nessa linha. **Substituir** mantém os ajustes da habilidade: ativada ou não, A IA decide / Só quando chamada e onde é usada.
- Também pode largar o ficheiro zip de uma habilidade ou um ficheiro `SKILL.md` em qualquer janela do GenOffice. Abre-se **Configurações ▸ Habilidades** com a mesma pré-visualização. Um zip conta como habilidade quando `SKILL.md` está no nível de topo ou cada pasta de topo tem um; com qualquer outro zip largado sozinho, **Configurações ▸ Habilidades** mostra "Nenhuma habilidade encontrada". Um ficheiro `SKILL.md` entra sozinho: ponha num zip uma habilidade que tenha mais ficheiros.
- **Linhas para ler antes de instalar** são linhas que pedem à IA que ignore as instruções anteriores, que esconda algo de si ou que siga instruções de um endereço externo, e caminhos `../` que apontam para fora da pasta da habilidade. Cada uma mostra o seu ficheiro e a sua linha. Não impedem a instalação, e uma habilidade sem estas linhas não é, por isso, segura.
- Ao transferir do GitHub, o GenOffice liga-se apenas a `github.com`, `api.github.com` e `codeload.github.com`, e não envia nenhum dado de início de sessão. Se o pacote for grande demais ou não passar nas verificações de segurança, nada é instalado.
- A página de uma habilidade no skills.sh (`https://skills.sh/owner/repo/skill`) é lida como essa habilidade no repositório do GitHub `owner/repo`. O GenOffice não se liga ao skills.sh.
- **Nova habilidade** abre um editor vazio onde escreve o nome, a descrição e as instruções. O campo **Título**, no topo, aceita um título em qualquer idioma; o nome é preenchido a partir do título e você pode alterá-lo. Se uma habilidade ativada de outra origem tiver o mesmo nome, você é consultado antes de salvar, e salvar desativa essa habilidade. Se o título não tiver letras latinas nem números, o nome é preenchido com `skill-` seguido de alguns caracteres. O nome é o que outros programas e a chamada com `/` usam, então pode ficar como está.

## Verificar atualizações

- Para uma habilidade instalada a partir do GitHub, **Verificar atualizações** no menu de mais opções procura conteúdo novo. O GitHub só é contactado quando clica.
- Se nada mudou, aparece «Atualizada». Se algo mudou, reveja os ficheiros alterados e a pré-visualização e clique em **Atualizar**.
- Se editou a habilidade depois de a instalar, aparece também «Suas edições serão perdidas».
- A atualização mantém o estado ativado ou desativado da habilidade, a escolha entre A IA decide e Só quando chamada e onde é usada.

## Voltar a uma versão anterior

Quando você edita uma das suas habilidades, instala outra com o mesmo nome no lugar dela ou a atualiza, a versão anterior fica guardada. Ela não vai para a lixeira.

- **Versões anteriores**, no fim de **Ver conteúdo** ou de **Editar**, lista as versões guardadas, da mais recente para a mais antiga, com quando e por que cada uma foi guardada e o tamanho.
- **Ver diferenças** mostra quais linhas de `SKILL.md` voltariam, quais sumiriam e quais outros arquivos mudariam.
- **Voltar a esta versão** coloca de volta os arquivos daquela versão exatamente como eram. A versão atual também fica guardada, então você pode voltar a ela. Se a habilidade está ativada e quando ela é usada continuam como você definiu.
- As versões guardadas ficam até você excluí-las. **Excluir** exclui uma de vez.
- As versões ficam na pasta `~/.ieumoffice/skill-history`. **Mover para a lixeira** em uma habilidade também envia as versões guardadas dela para a lixeira.

## Chamar uma habilidade no painel de IA

1. Escreva `/` ou `$` no início da caixa de entrada da IA ou logo a seguir a um espaço. A lista de habilidades ativadas aparece.
2. Continue a escrever para filtrar a lista. Por exemplo, `/meet` encontra `meeting-minutes`. As palavras da descrição também servem, por isso `/ata` também a encontra.
3. Escolha uma com as setas e prima Enter ou Tab. A habilidade passa a ser um chip por cima da caixa de entrada.
4. Escreva o que quer e envie. O GenOffice acrescenta o conteúdo da habilidade ao pedido.

- No painel de IA do Excel, `$` só abre a lista mesmo no início da caixa de entrada, para não atrapalhar endereços de célula como `$A$1`.
- Pode adicionar vários chips e remover um com ×. Esc só fecha a lista; não interrompe uma execução da IA.
- **Gerenciar habilidades…**, no fim da lista, abre **Configurações ▸ Habilidades**.
- Os chips ficam na mensagem enviada e na conversa guardada. Quando reabre uma conversa e envia de novo, o conteúdo atual da habilidade é lido outra vez. Uma habilidade removida ou desativada entretanto aparece como «Indisponível» no seu chip.
- Se o texto das habilidades a enviar for longo demais, aparece «As habilidades são grandes demais para enviar junto» e nada é enviado.

## Habilidades que a IA usa por iniciativa própria

- Para as habilidades ativadas e configuradas como A IA decide, os nomes e as descrições são passados à IA como uma lista. Quando uma corresponde ao pedido, a IA lê o conteúdo dela e usa-a.
- Quando a IA usa uma habilidade, a conversa mostra «Habilidade 〈nome〉 usada».
- A IA decide pela descrição se vai usar uma habilidade. Uma descrição que diga quando a habilidade deve ser usada ajuda a IA a escolher bem.

## Criar uma habilidade a pedido

1. No painel de IA, diga algo como «Guarda o que acabámos de fazer como habilidade» ou «Cria uma habilidade que escreva relatórios no estilo da nossa equipa».
2. A IA separa os passos e as regras que vale a pena repetir e mostra um cartão **Nova habilidade**. Os valores usados só desta vez, como nomes e datas, ficam fora das instruções.
3. Reveja e edite o nome, a descrição e as instruções no cartão. O nome é o que a lista de habilidades mostra e o que escreve depois de `/`: letras minúsculas inglesas, algarismos e hífenes. O campo **Título**, acima do nome, recebe o título que a lista mostra, em qualquer idioma.
4. Clique em **Salvar**. A nova habilidade é adicionada a minhas habilidades, já ativada, e aparece logo na lista de `/`.

- Nenhum ficheiro é gravado até clicar em **Salvar**. Se clicar em **Cancelar**, a conversa guarda-a apenas como «Proposta de habilidade não salva».
- Também pode pedir para alterar uma habilidade existente, por exemplo «Altera a habilidade de atas para a nossa maneira de trabalhar». O cartão passa a chamar-se **Alterar habilidade**. Uma das minhas habilidades é substituída com **Substituir**; uma habilidade integrada ou de outro programa é guardada como cópia em minhas habilidades e a original é desativada.

## Escolher onde uma habilidade é usada

Uma habilidade que só serve para um tipo de documento, como estilizar slides ou organizar uma planilha, pode aparecer apenas no painel de IA desse editor. Nos outros editores, a lista `/` e a lista de habilidades que a IA usa por conta própria ficam mais curtas, e a IA acerta mais a habilidade certa.

- Para uma das minhas habilidades, abra **Editar** e escolha **Todos os editores** ou **Somente estes editores** em **Onde é usada**. Os editores escolhidos ficam gravados no arquivo da habilidade e a acompanham quando você a exporta ou a leva para outro programa. **Somente estes editores** começa sem nenhum editor marcado; **Marcar todos** e **Desmarcar todos** mudam todos de uma vez.
- Para uma habilidade integrada ou de outro programa, mude em **Onde é usada** dentro de **Ver conteúdo**. Isso fica guardado apenas nas configurações deste PC; o arquivo da habilidade não muda.
- Uma habilidade que não é usada em todos os editores mostra isso na sua linha, por exemplo "Usada em: Apresentação".
- Quando a IA cria uma habilidade que só serve para um formato, ela também propõe onde usá-la; caso contrário, deixa todos os editores. Você pode mudar em **Onde é usada** no cartão antes de salvar.
- Perguntar à IA no Início e a janela do agente usam todas as habilidades ativadas, onde quer que estejam definidas para uso.

## Adicionar um documento como modelo

Quando cria uma habilidade no painel de IA de um editor, o documento atual pode ir junto como modelo. Marque **Salvar também este documento como modelo** no cartão, e o botão divide-se em dois.

- **Criar um modelo em branco**: uma cópia do documento abre-se num novo separador, «Pré-visualização do modelo - 〈título〉», e a IA desse separador apaga os valores preenchidos, como nomes, datas e informações pessoais. Reveja o separador, altere mais à mão se precisar e clique em **Salvar esta aba como modelo**; o separador tal como está nesse momento passa a ser o modelo.
- **Salvar o documento como está**: guarda o documento atual como modelo, sem alterações. Se o documento tiver partes que ocultou da IA, este botão fica bloqueado, para que o conteúdo oculto não acabe no modelo tal como está.
- O modelo é guardado como uma cópia do documento dentro da pasta da habilidade. O documento original não muda.

## Usar uma habilidade com modelo

- Uma habilidade com modelo mostra **Tem modelo** na lista.
- Chame-a como chip e envie: uma cópia do modelo abre-se como um novo documento sem título, e a IA desse separador continua o seu pedido. O painel original mantém «O trabalho com o modelo continua numa nova aba» e **Ir para a aba**.
- Quando a IA escolhe sozinha uma habilidade com modelo, nenhum separador se abre de imediato. Em vez disso, a conversa mostra um botão **Abrir um novo documento com este modelo**.
- Chamada num documento que já tem conteúdo, ela pergunta onde trabalhar em vez de abrir uma guia na hora. **Fazer neste documento** altera o documento atual conforme a habilidade, sem guia nova (o arquivo de modelo não é aberto). **Novo documento a partir do modelo (anexar este)** abre a cópia do modelo numa nova guia e envia o documento atual ao painel de IA dessa guia como anexo. Para anexá-lo, o documento atual precisa estar salvo. Se nunca foi salvo ou tem alterações não salvas, o painel avisa, e **Abrir sem anexar** abre a cópia sem ele. O botão que aparece quando a IA usa sozinha uma habilidade com modelo também anexa um documento com conteúdo. Os editores de Markdown e PDF não aceitam anexos, então um modelo que abre neles não recebe nada.
- Normalmente escolhe onde fica o novo documento na primeira vez que o guarda. Os editores de Markdown e HTML guardam na pasta predefinida, como sempre. O ficheiro de modelo em si continua como estava.

## Habilidades com scripts

- No painel de IA normal e no Ask AI do Início, os scripts de uma habilidade nunca são executados. Só o texto da habilidade chega à IA.
- Uma habilidade com scripts mostra **Tem scripts · funciona por completo na janela do agente**, e ao adicioná-la como chip aparece «Os scripts desta habilidade não são executados no painel de IA normal». O envio não é bloqueado.
- `hangeul-gosu` não mostra esta etiqueta, e o aviso não aparece no painel de IA do editor de Hangul. Ali o aplicativo cria o documento sozinho com o Python incluído.
- Para usar também os scripts, chame a habilidade na janela do agente. Veja [Modo agente](help://agent-mode).

## Habilidades integradas

| Habilidade                    | O que faz                                                                                                                                                                                                                                                                                                               |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `meeting-minutes`             | Transforma notas de reunião numa ata que mostra as decisões e as tarefas                                                                                                                                                                                                                                                |
| `internal-comms`              | Escreve avisos, boletins, relatórios de progresso, perguntas frequentes e outros textos internos                                                                                                                                                                                                                        |
| `humanizer`                   | Encontra as expressões que parecem escritas por IA e torna-as naturais                                                                                                                                                                                                                                                  |
| `copy-editing`                | Revê um texto em inglês já escrito para o tornar mais claro e conciso                                                                                                                                                                                                                                                   |
| `find-skills`                 | Encontra na janela do agente as habilidades de que precisa e sugere instalá-las                                                                                                                                                                                                                                         |
| `administration-report`       | Alinha um relatório à diretriz do Ministério do Interior e Segurança da Coreia: frases corridas, numeração padrão, fontes disponíveis em qualquer PC, tabelas simples                                                                                                                                                   |
| `administration-report-draft` | Escreve um relatório administrativo do zero no formato do ministério: seções, numeração Ⅰ·1·가, frases corridas, títulos de tabelas e fontes disponíveis                                                                                                                                                                |
| `docx`                        | Funciona só na janela do agente. Executa scripts para criar, editar e ler arquivos .docx na pasta do projeto. O Python e os pacotes que ele usa vêm com o aplicativo. Algumas etapas precisam de um programa como LibreOffice ou pandoc instalado neste PC                                                              |
| `pptx`                        | Funciona só na janela do agente. Executa scripts para criar, editar e ler arquivos .pptx na pasta do projeto. O Python e os pacotes que ele usa vêm com o aplicativo. Algumas etapas precisam de um programa como LibreOffice ou Poppler instalado neste PC                                                             |
| `xlsx`                        | Funciona só na janela do agente. Executa scripts para criar e editar arquivos .xlsx na pasta do projeto e recalcular as fórmulas. O Python e os pacotes que ele usa vêm com o aplicativo. Algumas etapas precisam de um programa como LibreOffice instalado neste PC                                                    |
| `pdf`                         | Funciona só na janela do agente. Executa scripts para ler, juntar e dividir arquivos .pdf na pasta do projeto e preencher formulários. O Python e os pacotes que ele usa vêm com o aplicativo. Algumas etapas precisam de um programa como Poppler ou qpdf instalado neste PC                                           |
| `hangeul-gosu`                | Cria documentos Hangul (.hwpx) com um layout bem cuidado: relatórios, planos, ofícios, avisos, boletins e fichas de atividades. Também preenche os formulários recebidos e verifica o texto, os números e a impressão. Tudo o que precisa já vem com o aplicativo, então não há mais nada para instalar                 |
| `hwp-document`                | Escreve um novo documento .hwp ou .hwpx do zero: escolhe a estrutura de relatório, plano, aviso, ofício ou ata, escreve no estilo do documento e confere o resultado                                                                                                                                                    |
| `hwp-worksheet`               | Cria em documento Hangul uma avaliação formativa, uma ficha de trabalho ou um questionário: questões ligadas aos objetivos de aprendizagem, alternativas erradas que revelam equívocos, um layout A4 com linha para o nome e linhas de resposta, e uma página de gabarito que explica cada alternativa errada           |
| `school-documents`            | Escreve em documento Hangul os documentos administrativos de uma escola (minutas e ofícios, planos, comunicados aos pais, relatórios de resultados, atas): pede os fatos necessários, deixa o desconhecido como ○○, escreve datas, horas, valores e anexos conforme as regras oficiais e confere as contas do orçamento |
| `mindmap`                     | Monta um mapa mental a partir de um tema ou de materiais: de três a sete ramos principais equilibrados, títulos curtos com o detalhe nas notas e uma conferência da estrutura no final                                                                                                                                  |
| `diagram`                     | Desenha um diagrama claro: escolhe o tipo adequado, mantém uma só direção, rótulos curtos e poucas cores, e confere sobreposições e formas soltas                                                                                                                                                                       |
| `html-document`               | Cria um documento HTML bom de ler na tela e limpo na impressão: define primeiro o leitor, o tamanho e o papel, depois confere as páginas e o conteúdo                                                                                                                                                                   |

`copy-editing` foi feita para textos de marketing em inglês. `find-skills` só funciona na janela do agente. Em **Ver conteúdo** de uma habilidade integrada, a descrição aparece no idioma da interface e as instruções são o texto entregue à IA, mostrado como foi escrito (em inglês). `docx`, `pptx`, `xlsx` e `pdf` funcionam só na janela do agente; eles executam scripts com o Python e os pacotes que vêm com o aplicativo, e algumas etapas precisam de programas como LibreOffice, pandoc ou Poppler instalados neste PC. `hwp-document`, `mindmap`, `diagram` e `html-document` são usados apenas no editor para o qual cada um foi escrito. `hangeul-gosu` cria documentos Hangul no painel de IA do editor Hangul e na janela do agente. Tudo o que precisa já vem com o aplicativo, então não há mais nada para instalar. As habilidades Hangul anteriores `hwp-document`, `hwp-worksheet`, `school-documents` e `hwp-official-prose` foram reunidas nela e não aparecem mais na lista; só voltam quando o aplicativo não consegue usar o Python que inclui. No editor Hangul, `administration-report` e `administration-report-draft` também dão lugar a ela. As provas continuam sendo feitas com `hwp-exam-paper`. Se você desativar ou ocultar `hangeul-gosu`, as habilidades antigas de Hangul e as duas habilidades administrativas também voltam ao editor de Hangul.

## Na janela do agente

- A janela do agente segue as mesmas configurações de ativação de **Configurações ▸ Habilidades**, e as habilidades são chamadas na caixa de entrada dela da mesma maneira, com `/` ou `$`.
- As habilidades em `.claude/skills` e `.agents/skills` da pasta do projeto são usadas nessa sessão sem precisarem de ser ativadas.
- A lista de habilidades fica fixa quando a sessão começa. Se ativar ou desativar habilidades durante uma sessão, aparece «As habilidades alteradas valem a partir da próxima sessão».
- Quando o agente cria uma habilidade, o mesmo cartão aparece na janela. Para o modelo, escolha entre os documentos abertos em separadores e os ficheiros da pasta do projeto.
- Quando o agente encontra uma habilidade que vale a pena instalar, aparece uma proposta de instalação. Abra-a com **Abrir pré-visualização** e clique pessoalmente em **Instalar**; caso contrário, nada é instalado. Uma habilidade instalada fica disponível a partir da próxima sessão.
