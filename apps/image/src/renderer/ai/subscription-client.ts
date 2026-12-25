import {
  useSubscriptionConnection as useSharedSubscriptionConnection,
  type SubscriptionConnection,
} from '@genoffice/ui'

export type { SubscriptionConnection }

export function useSubscriptionConnection(): SubscriptionConnection {
  return useSharedSubscriptionConnection({
    api: () => window.imageApi?.subscription,
    help: 'api',
  })
}
