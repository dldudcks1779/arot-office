import { useSubscriptionConnection as useShared, type SubscriptionConnection } from '@genoffice/ui'

export const useSubscriptionConnection = (): SubscriptionConnection =>
  useShared({ api: () => window.voiceApi?.subscription, help: 'api' })
