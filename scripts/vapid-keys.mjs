// Génère une paire de clés VAPID pour les notifications push : node scripts/vapid-keys.mjs
// Copier les deux valeurs dans Vercel (VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY). VAPID_SUBJECT est facultatif (défaut https://www.disjonio.app).
import {generateVapidKeys} from '../api/_lib/webpush.js';
const k=generateVapidKeys();
console.log('VAPID_PUBLIC_KEY='+k.publicKey);
console.log('VAPID_PRIVATE_KEY='+k.privateKey);
