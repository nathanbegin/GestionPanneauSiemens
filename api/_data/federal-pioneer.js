// Federal Pioneer « Stab-Lok » (anciens panneaux canadiens, plus vendus en grande surface), ajouté le 2026-12-14.
// Même format que generac.js. Seules les informations vérifiées dans une source citée sont inscrites ; le reste est marqué « à confirmer ».
// Représentation dans Disjonio : un circuit Stab-Lok (½ po) = une position de la grille ; un panneau « 132-64 » compte donc 64 positions.
export default {
 sources:{
  'FP-PLAQUE':{t:'Plaque du fabricant relevée sur photo d’un panneau installé (« Federal Pioneer Stab-lok », BE 132-64, 200 AMP, 120/240 V, 1 PHASE 3 WIRE / MONOPHASE 3 FILS), 2026-12-14',u:''},
  'FP-HD':{t:'Home Depot Canada — disjoncteurs Schneider Electric Stab-Lok NC030CP, NC015CP et NA2P100CP (fiches produit)',u:'https://homedepot.ca/product/schneider-electric-single-pole-30-amp-stab-lok-nc-plug-on-circuit-breaker/1000110450'},
  'FP-SE-AFI':{t:'Schneider Electric Canada — FAQ FA369248 : disjoncteurs anti-arc pour panneaux Stab-Lok (AFI seulement, pas de CAFI)',u:'https://www.se.com/ca/en/faqs/FA369248/'},
  'FP-SE-NEUF':{t:'Schneider Electric Canada — FAQ FAQ000261155 : disjoncteurs Stab-Lok authentiques, encore fabriqués pour le remplacement',u:'https://www.se.com/ca/en/faqs/FAQ000261155/'},
  'FP-INSPECT':{t:'InspectApedia — Federal Pioneer / Federal Pacific Stab-Lok (source tierce, non officielle)',u:'https://inspectapedia.com/fpe/FederalPioneer.htm'},
 },
 famille:{id:'FP',marque:'Federal Pioneer',gamme:'Stab-Lok (anciens centres de charge, aujourd’hui Schneider Electric)',pas:'½" par pôle (NC) ; pleine largeur 1" par pôle (NA)',barres:'À confirmer',pon:'Non',
  disj:'NC (½", 1 pôle) et NA (pleine largeur) : par ex. NC015CP, NC030CP, NA2P100CP. Disjoncteurs fabriqués par Schneider Electric Canada, pour remplacement ou ajout.',
  tandem:'Sans objet : les disjoncteurs NC sont déjà de ½ po (un circuit par position numérotée).',
  principal:'Disjoncteur principal séparé en bas du panneau (« 200 AMP » sur la plaque du modèle BE 132-64).',
  note:'Les disjoncteurs Stab-Lok ne fonctionnent que dans les panneaux résidentiels Federal Pioneer Stab-Lok (fiches Home Depot Canada). Pas de CAFI (anti-arc combiné) offert : seulement des AFI (NA15AFI, NA20AFI, NA15AFICP, NA20AFICP) comme remplacement des AFI existants ; pour de nouveaux circuits protégés contre les arcs, Schneider propose un sous-panneau QO ou Homeline. Numérotation imprimée : impairs à droite, pairs à gauche, du bas vers le haut. Sécurité : une source tierce (InspectApedia, non officielle) rapporte des défauts de déclenchement sur les disjoncteurs Federal Pioneer / Federal Pacific Stab-Lok ; le fabricant ne le confirme pas ici. Faites évaluer le panneau par un maître électricien avant d’y ajouter des charges.'},
 panneaux:[
  {famille:'FP',cat:'BE 132-64',type:'Centre de charge Stab-Lok 1 phase 3 fils',bus_A:200,principal_A:200,espaces:64,circuits:64,enveloppe:'À confirmer',pon:false,accepte:['FP'],statut:'Ancien (relevé sur plaque)',source:'FP-PLAQUE',
   note:'Plaque : 200 AMP, 120/240 V, 1 phase 3 fils. « 132-64 » se lit 32 espaces / 64 circuits (déduction, non confirmée par le fabricant). Dans Disjonio, chaque circuit de ½ po est une position : 64 positions. Les numéros imprimés (impairs à droite, pairs à gauche, depuis le bas) sont conservés comme repères du répertoire.'},
 ],
 disjoncteurs:[
  {famille:'FP',cat:'NC015CP',type:'Standard',poles:1,amps:15,kA:10,neutre:'—',espaces:1,source:'FP-HD',
   note:'Stab-Lok NC 1 pôle 15 A, ½ po, 120 V, 10 000 A ; conducteurs n° 14 à n° 6. Panneaux Federal Pioneer Stab-Lok seulement.'},
  {famille:'FP',cat:'NC030CP',type:'Standard',poles:1,amps:30,kA:10,neutre:'—',espaces:1,source:'FP-HD',
   note:'Stab-Lok NC 1 pôle 30 A, ½ po, 120 V, 10 000 A ; conducteurs n° 14 à n° 6. Panneaux Federal Pioneer Stab-Lok seulement.'},
  {famille:'FP',cat:'NA2P100CP',type:'Standard',poles:2,amps:100,kA:10,neutre:'—',espaces:4,source:'FP-HD',
   note:'Stab-Lok NA 2 pôles 100 A, 2 po de large (4 espaces de ½ po), 120/240 V, 10 000 A ; alimente par exemple un sous-panneau. Panneaux Federal Pioneer Stab-Lok seulement. Occupe 4 espaces : non plaçable directement dans le constructeur.'},
 ],
 anciennes:[
  {origine:'Federal Pioneer Stab-Lok — panneaux « BE » (ex. BE 132-64, 200 A, 1 phase 3 fils)',remplacement:'Pièces authentiques Schneider NC / NA (encore fabriquées) ; ou remplacement du centre de charge par un modèle actuel (Square D QO ou HomeLine, Siemens, Eaton)',fournisseur:'Schneider Electric Canada (marque Federal Pioneer)',
   note:'Disjoncteurs seulement compatibles avec les panneaux Stab-Lok. Pas de CAFI : pour de nouveaux circuits anti-arc, sous-panneau QO ou HomeLine (FAQ Schneider FA369248). Source tierce non officielle : défauts de déclenchement rapportés sur les Federal Pioneer / Federal Pacific Stab-Lok ; évaluation par un maître électricien recommandée.',source:'FP-SE-AFI'},
 ],
};
