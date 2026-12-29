import { createContext, useContext } from "react";
import type { ApiError } from "./api";

const en = {
  // Navigation
  cellar: "Cellar", choose: "Choose", camera: "Camera", bottles: "Bottles",
  add: "Add a bottle", close: "Close", cancel: "Cancel", save: "Save", back: "Back",
  loading: "Opening the cellar…",
  offline: "No connection. Showing the last known cellar.",
  // Sign in
  password: "Password", signIn: "Open the cellar", wrongPassword: "Wrong password",
  // Colours and status
  red: "Red", white: "White", rose: "Rosé", sparkling: "Sparkling", sweet: "Sweet",
  fortified: "Fortified",
  too_young: "Too young", ready: "Ready", peak: "At its peak", drink_soon: "Drink soon",
  past: "Past its best",
  // Cellar
  noRacks: "Start with your racks",
  noRacksHint: "Count the rows and columns of one rack. The 3D cellar is built from them.",
  addRack: "Add a rack", editRack: "Edit rack", racks: "Racks",
  drinkSoonCount: (n: number) => `${n} to drink soon`,
  bottleCount: (n: number) => (n === 1 ? "1 bottle" : `${n} bottles`),
  clearHighlight: "Show all", unplaced: "Not placed yet",
  // Rack
  name: "Name", rows: "Rows", columns: "Columns",
  staggered: "Every other row is shifted by half a slot",
  slotWidth: "Slot width (mm)", slotHeight: "Slot height (mm)",
  slotHint: "Measure from the middle of one bottle to the middle of the next.",
  position: "Position in the room", posX: "Along the wall (m)", posY: "Above the floor (m)",
  posZ: "Out from the wall (m)", angle: "Angle (°)",
  markerSize: "Marker size (mm)", printMarkers: "Print the camera markers",
  deleteRack: "Delete rack", deleteRackAsk: "Delete this rack? Its bottles are kept, not placed.",
  // Slot and bottle
  slotName: (rack: string, row: number, col: number) => `${rack}, row ${row}, column ${col}`,
  emptySlot: "This slot is empty", addHere: "Add a bottle here",
  drinkBetween: (a: number, b: number) => `Drink between ${a} and ${b}`,
  best: (a: number, b: number) => (a === b ? `best in ${a}` : `best from ${a} to ${b}`),
  source_appellation: "Typical for this appellation", source_style: "Typical for this style of wine",
  source_ai: "Estimated by the AI", source_manual: "Set by you",
  open: "Open this bottle", opened: "Opened", undo: "Undo", move: "Move", place: "Place",
  edit: "Edit wine", addMore: "Add more bottles", rating: "Rating", tasting: "Tasting note",
  labelPhoto: "Label", placePhoto: "Its spot", takePhoto: "Take a photo", removePhoto: "Remove photo",
  openAsk: "How was it?", confirmOpen: "Save and free the slot",
  deleteWine: "Delete this wine",
  deleteWineAsk: "Delete this wine, its bottles and photos? This cannot be undone.",
  // Add
  scanLabel: "Photograph the label", scanHint: "The front label is enough. Add the back if it has the details.",
  addBack: "Add another photo", reading: "Reading the label…", fillByHand: "Fill in by hand",
  noAi: "Label reading needs an AI model (see the README). You can fill in the details by hand.",
  check: "Check what was read", lowConfidence: "The label was hard to read, check every field.",
  producer: "Producer", wineName: "Wine", appellation: "Appellation", region: "Region",
  country: "Country", vintage: "Vintage", colour: "Colour", price: "Price per bottle (€)",
  grapes: "Grapes, separated by commas", notes: "Notes",
  windowTitle: "Drinking window", windowAuto: "Worked out from the wine",
  windowManual: "Set my own years",
  drinkFrom: "From", peakFrom: "Best from", peakTo: "Best until", drinkTo: "Until",
  where: "Where does it go?", whereHint: "Tap one slot per bottle.",
  unplacedCount: "Bottles without a slot",
  addBottles: (n: number) => (n === 1 ? "Add 1 bottle" : `Add ${n} bottles`),
  // Choose
  whatEat: "What are you eating?", dishPlaceholder: "Lamb, raclette, sushi…",
  any: "Any", anyPrice: "Any price", budget: "Budget per bottle", upTo: (n: number) => `Max €${n}`,
  occasion: "Occasion", everyday: "Ordinary evening", special: "Special occasion",
  forDish: (d: string) => `For ${d.toLowerCase()}`, toDrinkFirst: "To drink first",
  dishUnknown: "This dish is not recognised, so the list goes by age only. Try a main ingredient.",
  aiDish: "Pairing suggested by the AI",
  noMatch: "No bottle fits. Try a higher budget or another colour.",
  overBudget: (n: number) => `${n} over budget`, tooYoung: (n: number) => `${n} still too young`,
  heldBack: "Kept for a better day",
  heldBackHint: (n: number) => `Good matches above €${n}. Choose “Special occasion” to include them.`,
  heldUrgent: "Do not wait too long for this one",
  showIn3d: "Show in 3D", findCamera: "Find with camera",
  classic_pairing: "Classic pairing", great_pairing: "Great pairing", good_pairing: "Good pairing",
  no_price: "No price entered",
  // Camera
  cameraStart: "Turn on the camera", cameraDenied: "The camera is blocked. Allow it for this site in your browser settings.",
  cameraInsecure: "The camera only works over HTTPS. The README explains how to set it up.",
  cameraNone: "No camera was found on this device.",
  aim: "Aim at a rack so that at least two markers are visible",
  oneMarker: "One marker in view. Step back to see two for better precision.",
  tapBottle: "Tap a bottle to see what it is",
  nothingHere: (rack: string) => `None of these bottles is in ${rack}`,
  showing: "Showing", soonest: "To drink soon", selection: "Your choice",
  freeze: "No markers? Place the corners by hand",
  freezeHint: "Drag the four corners onto the outer corners of the slots.", whichRack: "Which rack is it?",
  live: "Back to live view",
  // List
  search: "Search", inCellar: "In the cellar", drunk: "Drunk", exportCsv: "Download as CSV",
  empty: "No bottles yet", emptyHint: "Photograph a label to add the first one.",
  noResults: "Nothing matches.",
  // Markers
  markersTitle: (rack: string) => `Markers for ${rack}`,
  markersHint: "Print at 100%, cut along the grey lines, and stick each one beside the rack: touching its side, level with the top or bottom of the slots.",
  markersCheck: (mm: number) => `Check with a ruler: the black squares must measure ${mm} mm.`,
  print: "Print",
  corner0: "Left side, top", corner1: "Right side, top", corner2: "Right side, bottom", corner3: "Left side, bottom",
  // Errors
  errOffline: "No connection, nothing was saved. Try again when you have signal.",
  errTaken: "There is already a bottle in one of these slots.",
  errRackSmall: "Some bottles would lose their slot. Move them first.",
  errLabel: "No wine label found. Try closer, with less glare.",
  errAi: "The AI model did not answer. Try again or fill in by hand.",
  errMany: "Too many attempts. Wait a few minutes.",
  errOther: "That did not work. Try again.",
  errWindow: "The years must be in order.",
};

type Dictionary = typeof en;

const fr: Dictionary = {
  cellar: "Cave", choose: "Choisir", camera: "Caméra", bottles: "Bouteilles",
  add: "Ajouter une bouteille", close: "Fermer", cancel: "Annuler", save: "Enregistrer", back: "Retour",
  loading: "Ouverture de la cave…",
  offline: "Pas de connexion. Dernier état connu de la cave.",
  password: "Mot de passe", signIn: "Ouvrir la cave", wrongPassword: "Mot de passe incorrect",
  red: "Rouge", white: "Blanc", rose: "Rosé", sparkling: "Bulles", sweet: "Moelleux", fortified: "Muté",
  too_young: "Trop jeune", ready: "Prêt", peak: "À son apogée", drink_soon: "À boire vite",
  past: "Sur le déclin",
  noRacks: "Commencez par vos casiers",
  noRacksHint: "Comptez les rangées et les colonnes d'un casier. La cave 3D est construite à partir de là.",
  addRack: "Ajouter un casier", editRack: "Modifier le casier", racks: "Casiers",
  drinkSoonCount: (n) => `${n} à boire vite`,
  bottleCount: (n) => (n <= 1 ? `${n} bouteille` : `${n} bouteilles`),
  clearHighlight: "Tout afficher", unplaced: "Pas encore rangées",
  name: "Nom", rows: "Rangées", columns: "Colonnes",
  staggered: "Une rangée sur deux est décalée d'un demi-emplacement",
  slotWidth: "Largeur d'un emplacement (mm)", slotHeight: "Hauteur d'un emplacement (mm)",
  slotHint: "Mesurez du milieu d'une bouteille au milieu de la suivante.",
  position: "Position dans la pièce", posX: "Le long du mur (m)", posY: "Au-dessus du sol (m)",
  posZ: "En avant du mur (m)", angle: "Angle (°)",
  markerSize: "Taille des marqueurs (mm)", printMarkers: "Imprimer les marqueurs caméra",
  deleteRack: "Supprimer le casier",
  deleteRackAsk: "Supprimer ce casier ? Ses bouteilles sont gardées, sans emplacement.",
  slotName: (rack, row, col) => `${rack}, rangée ${row}, colonne ${col}`,
  emptySlot: "Cet emplacement est vide", addHere: "Ajouter une bouteille ici",
  drinkBetween: (a, b) => `À boire entre ${a} et ${b}`,
  best: (a, b) => (a === b ? `idéal en ${a}` : `idéal de ${a} à ${b}`),
  source_appellation: "Garde typique de cette appellation", source_style: "Garde typique de ce style de vin",
  source_ai: "Estimé par l'IA", source_manual: "Défini par vous",
  open: "Ouvrir cette bouteille", opened: "Ouverte", undo: "Annuler", move: "Déplacer", place: "Ranger",
  edit: "Modifier le vin", addMore: "Ajouter des bouteilles", rating: "Note", tasting: "Dégustation",
  labelPhoto: "Étiquette", placePhoto: "Son emplacement", takePhoto: "Prendre une photo", removePhoto: "Retirer la photo",
  openAsk: "Alors, ce vin ?", confirmOpen: "Enregistrer et libérer la place",
  deleteWine: "Supprimer ce vin",
  deleteWineAsk: "Supprimer ce vin, ses bouteilles et ses photos ? C'est définitif.",
  scanLabel: "Photographier l'étiquette", scanHint: "L'étiquette avant suffit. Ajoutez le dos s'il contient les détails.",
  addBack: "Ajouter une autre photo", reading: "Lecture de l'étiquette…", fillByHand: "Remplir à la main",
  noAi: "La lecture d'étiquette demande un modèle d'IA (voir le README). Vous pouvez remplir à la main.",
  check: "Vérifiez la lecture", lowConfidence: "Étiquette difficile à lire, vérifiez chaque champ.",
  producer: "Producteur", wineName: "Vin", appellation: "Appellation", region: "Région",
  country: "Pays", vintage: "Millésime", colour: "Couleur", price: "Prix par bouteille (€)",
  grapes: "Cépages, séparés par des virgules", notes: "Notes",
  windowTitle: "Période de garde", windowAuto: "Calculée d'après le vin",
  windowManual: "Choisir les années",
  drinkFrom: "Dès", peakFrom: "Idéal dès", peakTo: "Idéal jusqu'à", drinkTo: "Jusqu'à",
  where: "Où la ranger ?", whereHint: "Touchez un emplacement par bouteille.",
  unplacedCount: "Bouteilles sans emplacement",
  addBottles: (n) => (n <= 1 ? `Ajouter ${n} bouteille` : `Ajouter ${n} bouteilles`),
  whatEat: "Qu'est-ce qu'on mange ?", dishPlaceholder: "Agneau, raclette, sushi…",
  any: "Tous", anyPrice: "Tous les prix", budget: "Budget par bouteille", upTo: (n) => `Max ${n} €`,
  occasion: "Occasion", everyday: "Soir ordinaire", special: "Grande occasion",
  forDish: (d) => `Avec : ${d.toLowerCase()}`, toDrinkFirst: "À boire en premier",
  dishUnknown: "Plat non reconnu : la liste suit seulement l'âge. Essayez l'ingrédient principal.",
  aiDish: "Accord proposé par l'IA",
  noMatch: "Aucune bouteille ne convient. Essayez un budget plus haut ou une autre couleur.",
  overBudget: (n) => `${n} hors budget`, tooYoung: (n) => `${n} encore trop jeune${n > 1 ? "s" : ""}`,
  heldBack: "Gardées pour un meilleur jour",
  heldBackHint: (n) => `Bons accords au-dessus de ${n} €. Choisissez « Grande occasion » pour les inclure.`,
  heldUrgent: "N'attendez pas trop pour celle-ci",
  showIn3d: "Voir en 3D", findCamera: "Trouver à la caméra",
  classic_pairing: "Accord classique", great_pairing: "Très bon accord", good_pairing: "Bon accord",
  no_price: "Prix non renseigné",
  cameraStart: "Activer la caméra", cameraDenied: "La caméra est bloquée. Autorisez-la pour ce site dans les réglages du navigateur.",
  cameraInsecure: "La caméra ne marche qu'en HTTPS. Le README explique comment faire.",
  cameraNone: "Aucune caméra trouvée sur cet appareil.",
  aim: "Visez un casier en gardant au moins deux marqueurs visibles",
  oneMarker: "Un seul marqueur visible. Reculez pour en voir deux et gagner en précision.",
  tapBottle: "Touchez une bouteille pour savoir ce que c'est",
  nothingHere: (rack) => `Aucune de ces bouteilles n'est dans ${rack}`,
  showing: "Afficher", soonest: "À boire vite", selection: "Votre choix",
  freeze: "Pas de marqueurs ? Placer les coins à la main",
  freezeHint: "Glissez les quatre coins sur les coins extérieurs des emplacements.", whichRack: "Quel casier est-ce ?",
  live: "Revenir au direct",
  search: "Rechercher", inCellar: "En cave", drunk: "Bues", exportCsv: "Télécharger en CSV",
  empty: "Aucune bouteille", emptyHint: "Photographiez une étiquette pour ajouter la première.",
  noResults: "Aucun résultat.",
  markersTitle: (rack) => `Marqueurs pour ${rack}`,
  markersHint: "Imprimez à 100 %, découpez sur les traits gris et collez chacun à côté du casier : contre son flanc, au niveau du haut ou du bas des emplacements.",
  markersCheck: (mm) => `Vérifiez à la règle : les carrés noirs doivent mesurer ${mm} mm.`,
  print: "Imprimer",
  corner0: "Côté gauche, en haut", corner1: "Côté droit, en haut", corner2: "Côté droit, en bas", corner3: "Côté gauche, en bas",
  errOffline: "Pas de connexion, rien n'a été enregistré. Réessayez avec du réseau.",
  errTaken: "Un de ces emplacements contient déjà une bouteille.",
  errRackSmall: "Des bouteilles perdraient leur emplacement. Déplacez-les d'abord.",
  errLabel: "Aucune étiquette trouvée. Essayez de plus près, avec moins de reflets.",
  errAi: "Le modèle d'IA n'a pas répondu. Réessayez ou remplissez à la main.",
  errMany: "Trop d'essais. Attendez quelques minutes.",
  errOther: "Cela n'a pas marché. Réessayez.",
  errWindow: "Les années doivent être dans l'ordre.",
};

export type Lang = "en" | "fr";
export const detectLang = (): Lang => (navigator.language.startsWith("fr") ? "fr" : "en");

const I18n = createContext<{ lang: Lang; t: Dictionary }>({ lang: "en", t: en });
export const I18nProvider = I18n.Provider;
export const dictionary = (lang: Lang) => ({ lang, t: lang === "fr" ? fr : en });
export const useI18n = () => useContext(I18n);

export function errorText(t: Dictionary, error: unknown, context?: "rack" | "label"): string {
  const status = (error as ApiError).status;
  if (status === 0) return t.errOffline;
  if (status === 409) return context === "rack" ? t.errRackSmall : t.errTaken;
  if (status === 429) return t.errMany;
  if (context === "label" && status === 422) return t.errLabel;
  if (status === 502 || status === 503) return t.errAi;
  return t.errOther;
}

export const euros = (lang: Lang, price: number) =>
  new Intl.NumberFormat(lang, {
    style: "currency", currency: "EUR", minimumFractionDigits: Number.isInteger(price) ? 0 : 2,
  }).format(price);
