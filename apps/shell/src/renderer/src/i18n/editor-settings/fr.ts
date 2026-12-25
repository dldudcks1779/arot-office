import type { zh } from './zh'

export const fr = {
  sectionDesc:
    'Les éditeurs désactivés disparaissent des listes de nouveaux documents ; à l’ouverture d’un de leurs fichiers, l’app demande s’il faut les réactiver. Les documents déjà ouverts restent ouverts.',
  aiOffKeeps:
    'Désactiver l’IA conserve vos connexions, clés, compétences et réglages ; en la réactivant, tout revient. Les commandes du terminal et MCP continuent de fonctionner.',
  aiOffAsk: 'Tâches d’IA en cours : {count}. Les arrêter et désactiver l’IA ?',
  aiOffStop: 'Arrêter et désactiver',
  aiOffCancel: 'Annuler',
  saveFailed: 'Modification impossible. Réessayez.',
  videoName: 'Éditeur vidéo',
  videoNone:
    'Coupez des vidéos, ajoutez des sous-titres et enregistrez-les en MP4. À ajouter seulement si vous en avez besoin (téléchargement d’environ {size} Mo).',
  videoOutdated:
    'Cette version nécessite un nouveau téléchargement (environ {size} Mo). Vos vidéos sont conservées.',
  videoAdd: 'Ajouter',
  videoAddFile: 'Ajouter depuis un fichier…',
  videoUpdate: 'Mettre à jour',
  videoGetting: 'Téléchargement {percent} %',
  videoUnpacking: 'Installation {percent} %',
  videoReady: 'Ajouté. Créez une vidéo avec le + de la barre d’onglets ({size} Mo utilisés).',
  videoRemove: 'Supprimer',
  videoRemoving: 'Suppression…',
  videoRemoveAsk: 'Supprimer l’éditeur vidéo ? Vos vidéos sont conservées.',
  videoFailedDownload:
    'Le téléchargement a échoué. Vérifiez votre connexion Internet et réessayez.',
  videoFailedFile: 'Ce fichier ne correspond pas à cette version.',
  videoFailedDisk: 'Enregistrement impossible. Vérifiez l’espace libre sur le disque.',
  videoFailedOpen: 'Fermez d’abord tous les onglets vidéo ouverts, puis supprimez-le.',
  videoFailedRemove:
    'Certains fichiers n’ont pas pu être supprimés. Redémarrez l’application et réessayez.',
} satisfies Record<keyof typeof zh, string>
