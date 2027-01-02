// Stable identifiers are independent of the visible list name.
const field = ([key,label,type='text']) => ({key,label,type,required:false});
const common = [['note','Popis','memo'],['link','Odkaz','url']];
function preset(id,name,icons,usage,fields) {
  return {id,name,icons:icons.split(' '),usage,fields:[...fields,...common].map(field)};
}
export const presets = [
  preset('books','Knihy','book-open books notebook graduation-cap brain','once',[['author','Autor'],['genre','Žánr'],['pages','Stran','number']]),
  preset('films','Filmy','film-strip film-slate popcorn television ticket','once',[['director','Režie'],['year','Rok','number'],['csfd','ČSFD','url']]),
  preset('series','Seriály','television popcorn film-strip armchair moon-stars','repeat',[['platform','Platforma'],['season','Řada','number'],['episode','Díl','number']]),
  preset('games','Videohry','game-controller strategy puzzle-piece trophy rocket','repeat',[['platform','Platforma'],['coop','Kooperace','boolean']]),
  preset('board','Deskové hry','dice-five checkerboard strategy puzzle-piece users','repeat',[['players','Počet hráčů','number'],['minutes','Minut','number']]),
  preset('music','Hudba','music-notes headphones guitar piano-keys microphone-stage','repeat',[['artist','Interpret'],['album','Album']]),
  preset('culture','Kulturní akce','ticket mask-happy microphone-stage guitar palette','once',[['place','Místo'],['price','Vstupné','money']]),
  preset('food','Restaurace','fork-knife pizza hamburger coffee wine','repeat',[['place','Adresa'],['cuisine','Kuchyně'],['price','Cena','money']]),
  preset('recipes','Recepty','cooking-pot bowl-food cake cookie pizza','repeat',[['ingredients','Suroviny','memo'],['minutes','Minut','number'],['servings','Porce','number']]),
  preset('trips','Výlety','mountains map-trifold person-simple-hike backpack train','once',[['place','Cíl'],['distance','Kilometry','number']]),
  preset('travel','Cestování','airplane suitcase-rolling compass sailboat train','once',[['place','Destinace'],['days','Počet dní','number'],['budget','Rozpočet','money']]),
  preset('sports','Sport','barbell basketball person-simple-run person-simple-swim bicycle','regular',[['place','Místo'],['minutes','Minut','number']]),
  preset('together','Společné aktivity','users heart handshake campfire coffee','repeat',[['place','Místo'],['indoors','Uvnitř','boolean']]),
  preset('creative','Kreativní aktivity','palette paint-brush scissors pencil-simple camera','repeat',[['materials','Pomůcky','memo']]),
  preset('general','Obecné nápady','lightbulb star sparkle flag heart','once',[]),
];
export const startingProfile = (list,original,types) => {
  const match=original || types.find(t=>t.kind===(list.setup?.kind || 'general'));
  if (!match && list.setup) throw {reason:'Šablona seznamu není dostupná. Obnov přehled.'};
  return match || types[0];
};
export function completion(row) {
  if (row.private || !row.completed || !row.last_done) return '';
  const day = new Date(row.last_done).toLocaleDateString('cs-CZ',{timeZone:'Europe/Prague'});
  return row.completed + '× · ' + day;
}
