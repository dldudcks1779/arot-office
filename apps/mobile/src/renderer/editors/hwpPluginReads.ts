const PLUGIN_READS =
  /^((read|list)[A-Z]\w*|document(Profile|Revision|Fonts|Shape)|foreignChanges|formatting|pageCount|pageSetup|pageLayout)$/

/** A method of the page editor's plugin that only reads (METHODS in apps/hwp/src/renderer/ai/agent-bridge.ts). */
export const isPluginRead = (method: string): boolean => PLUGIN_READS.test(method)
