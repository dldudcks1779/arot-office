# Ferramentas de PDF

Uma janela para tarefas diárias com PDF, começando pela tarefa desejada. O resultado é sempre salvo como um novo arquivo e o original não é alterado. Todas as ferramentas funcionam apenas neste PC e não usam IA.

## Como funciona

1. Na tela inicial, clique em **Ferramentas de PDF ›** ao lado de **Abrir arquivo**, ou abra **Ferramentas de PDF** na guia **Página** do editor de PDF. Uma janela separada será aberta.
2. Escolha uma tarefa (ou pesquise pelo nome), selecione ou arraste os arquivos necessários, ajuste as opções e clique em **Salvar como novo arquivo**.
3. Após salvar, **Abrir em uma aba** abre o resultado na hora, **Mostrar na pasta** abre a pasta e **Continuar com este arquivo** envia o resultado direto para outra ferramenta.

## As ferramentas

| Grupo                   | Ferramentas                                                                                                                                          |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Organizar páginas       | Mesclar PDF, Dividir PDF, Extrair páginas como PDF, Organizar páginas, Mesclagem intercalada, Inverter ordem, Girar todas, Remover páginas em branco |
| Preparar para impressão | Preparar para frente e verso, Combinar páginas, Tamanho da página, Dividir páginas                                                                   |
| Decorar                 | Adicionar um fundo                                                                                                                                   |
| Limpar                  | Remover anotações                                                                                                                                    |
| Converter               | Imagens para PDF, Documentos para PDF, Exportar imagens, Converter PDF, Salvar como texto, OCR de PDF digitalizado                                   |
| Tamanho e segurança     | Reduzir tamanho, Adicionar senha, Remover senha, Reparar arquivo, Ocultar dados pessoais                                                             |
| No editor de PDF        | Marca d'água e cabeçalho/rodapé, Recortar páginas, Editar, assinar, ocultar                                                                          |

Os cartões de **No editor de PDF** abrem o PDF escolhido em uma guia do editor. Escolha o comando na faixa de opções.

## Bom saber

- Não é possível sobrescrever um arquivo de origem nem um arquivo aberto com alterações não salvas.
- Você pode arrastar e soltar arquivos diretamente na janela. Ferramentas de PDF único também aceitam **Modo em lote** para processar vários PDFs em uma pasta de saída (exceto Dividir PDF e Ocultar dados pessoais).
- Ao adicionar um PDF protegido por senha, digite a senha no próprio painel para desbloquear uma cópia sem criptografia para esta tarefa. Arquivos cuja senha você não conhece não podem ser abertos.
- **Reduzir tamanho** mostra o uso de espaço (imagens, fontes, fluxos, metadados) e oferece níveis prontos, tamanho-alvo, tons de cinza, otimização para web e remoção de metadados.
- **Organizar páginas** permite reordenar, girar, duplicar, excluir ou inserir páginas em branco com miniaturas e combinar páginas de vários PDFs.
- **Documentos para PDF** converte arquivos Word, Excel, PowerPoint, HWP, Markdown, HTML, mapas mentais e EPUB em PDF (um a um ou mesclados). Ao converter HTML ou Markdown com imagens remotas na web, essas URLs podem ser buscadas durante a renderização, como na exportação normal para PDF.
- **OCR de PDF digitalizado** adiciona uma camada de texto invisível e pesquisável a PDFs digitalizados usando o mecanismo de OCR offline integrado.
- **Reparar arquivo** recupera apenas as partes ainda legíveis. Abra o novo arquivo e confira se não falta nenhuma página.
- **Remover páginas em branco** exibe apenas candidatas. Só as páginas marcadas são removidas, e qualquer página com pelo menos um caractere nunca aparece como candidata.
- **Remover anotações** mantém campos de formulário e remove links apenas quando marcados. O conteúdo das anotações removidas não permanece no novo arquivo.
- **Dividir PDF** separa por intervalos personalizados (com opção de mesclar), número de páginas, marcadores ou tamanho máximo, com escolha de nomenclatura e subpasta.

## Procurar e ocultar dados pessoais

**Ocultar dados pessoais** encontra dados pessoais em PDF com camada de texto, deixa você revisar cada achado e depois grava um PDF ocultado e um arquivo de texto com pseudônimos. Trabalha só neste PC e não usa IA nem rede.

- Escolha os tipos a procurar e o nível de correspondência. Ponha primeiro em **Nomes a ocultar** os nomes que aparecem sem rótulo, como no cabeçalho de uma página.
- Os nomes coreanos da lista também são encontrados sem o sobrenome e quando uma quebra de linha ou espaços os dividem. Os nomes que também são palavras comuns, como 지원 ou 하늘, aparecem desmarcados com o texto ao redor para que você decida. Um nome de uma só sílaba não é procurado sozinho.
- A ferramenta trabalha com um PDF por vez. **Procurar** passa por cada página do arquivo; clique em **Nova tarefa** antes de adicionar outro.
- A tabela de revisão mostra a página, o tipo, o valor e uma observação. Nomes e endereços aparecem como **Precisa de revisão**. **Ver valor** mostra um valor e **Todo este valor** marca ou desmarca todos os locais em que ele aparece.
- Nada é ocultado sozinho: só o que ficar marcado é removido. **Marcar mais** permite arrastar um retângulo sobre o que a procura não viu.
- O PDF ocultado não pode ser desfeito, e o arquivo de texto troca cada valor por uma marca como `{{성명1}}`. A tabela de correspondência fica na memória a menos que você pressione **Salvar tabela**, e nunca é gravada junto aos resultados.
- As informações do documento, os marcadores e os anexos também são limpos, e o resultado é conferido antes de ser salvo. Uma página que é só imagem não pode ser procurada, e a ferramenta diz isso em vez de afirmar que o resultado está limpo.

## Experimente para

| Situação                                                                          | Ferramentas                                     |
| --------------------------------------------------------------------------------- | ----------------------------------------------- |
| Imprimir vários documentos frente e verso de uma vez, cada um começando na frente | Preparar para frente e verso → Combinar páginas |
| Juntar páginas ímpares e pares de um scanner simples em um único PDF              | Mesclagem intercalada                           |
| Reordenar páginas, excluir extras ou inserir uma página divisória em branco       | Organizar páginas                               |
| Tornar um PDF digitalizado pesquisável                                            | OCR de PDF digitalizado                         |
| Converter arquivos Office, HWP, Markdown, HTML, mapas mentais ou EPUB em PDF      | Documentos para PDF                             |
| Salvar páginas de PDF como imagens PNG ou JPG (ou arquivo ZIP)                    | Exportar imagens                                |
| Converter um PDF em Word, Excel, PowerPoint, HWPX, Markdown ou EPUB               | Converter PDF                                   |
| Reduzir um PDF para caber no limite de anexo de e-mail                            | Reduzir tamanho                                 |
| Aplicar papel timbrado de empresa ou organização em todas as páginas              | Adicionar um fundo                              |
| Limpar comentários antes de enviar um documento revisado                          | Remover anotações                               |
| Reunir várias fotos em um só PDF com rotação e qualidade ajustadas                | Imagens para PDF                                |
| Um PDF cujo download parou pela metade não abre                                   | Reparar arquivo                                 |
