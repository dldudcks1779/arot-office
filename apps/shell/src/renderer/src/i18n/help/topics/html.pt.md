# O editor HTML

O editor HTML abre .html / .htm com dois modos: **Visualizar** (a página renderizada) e **Código**.

- **Visualizar**: renderização a sério; as folhas de estilo e imagens relativas são carregadas a partir de junto do ficheiro.
- **Inspetor de visualização**: clique para selecionar um elemento, clique duas vezes para editar o respetivo texto no local, elimine pela barra de ferramentas e pergunte à IA sobre a seleção.
- **Slides**: uma página de slides ganha uma lista de slides à esquerda da pré-visualização, desenhada pela própria página; clique num deles para o mostrar. Uma edição que recarrega a pré-visualização volta ao slide em que estava, e as teclas que escreve no texto de um slide nunca o fazem avançar.
- **Modo de código**: edita o HTML; ctrl+F procura e Substituir guarda a marcação reescrita.
- **Salvar**: fiel byte a byte (BOM/CRLF/quebra de linha final preservados); um salvamento sem alterações não reescreve.
- **Zoom**: ctrl+roda/pinça dimensiona a pré-visualização; ctrl+Z dentro da pré-visualização desfaz a última edição.
- **Ocultar da IA**: no modo código, clique direito numa seleção — conteúdo de elemento, valor de atributo, strings de script — e o modelo vê um espaço reservado; a página renderizada nunca muda (detalhes no capítulo do painel de IA).

## Editar slides

A lista de slides à esquerda é o próprio índice da apresentação: cada miniatura é desenhada pela página, e o slide mostrado fica realçado na lista.

- **Percorrer os slides**: clique numa miniatura e use as setas (ou Page Up/Page Down, Home/End) para mostrar o slide anterior, seguinte, primeiro ou último. O foco acompanha a lista, e a lista desloca-se para manter a miniatura atual visível.
- **Adicionar, copiar e eliminar**: clique com o botão direito numa miniatura (ou prima Shift+F10 ou a tecla de menu) para Novo slide, Duplicar, Mover para cima, Mover para baixo e Eliminar. As mesmas ações têm teclas: Ctrl/Cmd+M ou Enter adiciona um slide depois do atual, Ctrl/Cmd+D duplica-o, Delete ou Backspace elimina-o e Ctrl/Cmd+Shift+seta para cima/baixo move-o. Também pode arrastar uma miniatura para um novo lugar; uma linha marca onde vai ficar, e Escape cancela o arrasto. O último slide não pode ser eliminado.
- **Deslocar um slide ampliado**: o slide é desenhado no seu próprio tamanho e reduzido para caber. Depois de ampliar, desloque com a barra de deslocamento ou mantenha Space (ou o botão do meio do rato) premido e arraste para mover a vista. Manter Space mostra um cursor de mão; um toque em Space numa página normal continua a deslocá-la para baixo.
- **Editar texto e elementos**: faça duplo clique no texto de um slide para o editar no local; Enter (ou Shift+Enter) insere uma quebra de linha (`<br>`). Os elementos podem ser copiados, cortados, colados e duplicados com Ctrl/Cmd+C/X/V/D; sem nada selecionado, o conteúdo colado entra dentro do slide mostrado. O painel de estilo abre-se como uma coluna ao lado do slide, por isso nunca o tapa.
- **Procurar e anular**: Ctrl/Cmd+F procura no código e passa para o slide que contém a ocorrência; fechar a procura repõe a vista como estava. Anular e refazer também passam para o slide que alteraram.
- **Notas do orador**: a faixa por baixo do slide contém as notas do slide mostrado. São guardadas no lugar de notas da própria página (`data-notes` ou um elemento `aside.notes`, como a apresentação já usa) e confirmadas ao clicar noutro sítio ou premir Ctrl/Cmd+Enter. A faixa pode ser recolhida e a altura alterada pela aresta superior.
- **Apresentar**: F5 inicia a apresentação em ecrã inteiro a partir do slide mostrado, Ctrl+F5 ou Shift+F5 apresenta-a no separador, e Escape ou F5 termina. As teclas funcionam logo, sem clicar primeiro no slide.

## A barra de ferramentas

Clique num elemento da pré-visualização e uma barra de ferramentas flutua por cima dele:

![A barra de ferramentas flutuante sobre um elemento selecionado](img/html-toolbar.png)

- **Ficheiro e histórico**: Salvar, Salvar Como…, Desfazer, Refazer, Localizar; o interruptor de **Salvamento automático** grava as alterações periodicamente.
- Interruptor **Visualizar / Código**; **Apresentar** mostra a página em ecrã inteiro.
- **Formatação**: negrito, itálico, aumentar/diminuir o tamanho da fonte; e o **painel de estilo** do elemento selecionado (cores e mais).
- **Inserir**: título, parágrafo, tabela, imagem (por ligação), Mais.
- **Ações de imagem** (com uma imagem selecionada): cortar, **remover o plano de fundo**, substituir, bloquear a proporção.
- **Ações de elemento** (com um elemento selecionado no inspetor de visualização): eliminar, duplicar, mover para cima/baixo.
- **Botão de IA**: abre o painel de IA; pergunte diretamente sobre o elemento selecionado.

## Exportação

Menu Arquivo, tudo local e tudo pergunta onde colocar o resultado:

- **Exportar como Word…** e **Exportar como PDF…** escrevem um .docx ou .pdf a sério.
- **Exportar como ODT…** grava um .odt (texto OpenDocument) pela mesma conversão da exportação para Word; se algo mudar ou se perder no caminho, você vê a lista e confirma antes.
- **Exportar como HTML de arquivo único…** escreve um único .html com as imagens incorporadas. Não substitui o ficheiro que tem aberto neste momento e indica-lhe quantas imagens não conseguiu incorporar.

## Inserir esqueleto

Para uma página em branco, **Inserir ▸ Inserir esqueleto** escreve um documento mínimo em modo de normas:

```html
<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title></title>
  </head>
  <body></body>
</html>
```

Cada parte está lá por uma razão, e é por isso que isto é um comando e não algo que se escreva à mão:

- o **doctype**, ou a pré-visualização corre em modo de quirks, onde as dimensões das caixas e a disposição das tabelas seguem regras diferentes das que espera;
- o **`lang`**, ou um leitor de ecrã fica sem nenhuma linguagem para ler a página e o navegador escolhe uma fonte e um corretor ortográfico para a linguagem errada;
- o **charset**, ou uma página de texto não latino pode descodificar-se como texto ilegível.

A meta de viewport está deliberadamente ausente: isto é renderizado num painel de ambiente de trabalho, sem nenhuma viewport móvel para que afete.

O `lang` segue o idioma da interface da aplicação, por isso o esqueleto que insere é aquele para o qual as suas ferramentas já estão preparadas. Edite-o livremente depois.

O item só aparece no modo de edição, e apenas enquanto o documento está vazio — não há nada para inserir um esqueleto _dentro_ quando já há conteúdo.

## Editar equação

Digite visualmente ou edite LaTeX. O HTML mantém o código para edições futuras.

Escolha Inserir equação na barra, use o campo visual, os modelos ou LaTeX e aplique. Clique em uma equação salva na prévia para editá-la. Para inserir no texto, selecione um parágrafo e desative a linha separada; a equação será adicionada ao final dele.

Uma expressão que o compositor não aceita não se perde: a equação mantém o código LaTeX e mostra o texto bruto na página, para reabrir e corrigir.
