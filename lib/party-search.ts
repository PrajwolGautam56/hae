export function matchingParties<T extends { name: string }>(parties: T[], search: string, limit = 20): T[] {
  const query = search.trim().toLocaleLowerCase();
  if (!query) return parties.slice(0, limit);
  const matches = parties.filter(party => party.name.toLocaleLowerCase().startsWith(query));
  if (matches.length >= limit) return matches.slice(0, limit);
  const remaining = parties.filter(party => !party.name.toLocaleLowerCase().startsWith(query) && party.name.toLocaleLowerCase().split(/\s+/).some(word => word.startsWith(query)));
  return [...matches, ...remaining].slice(0, limit);
}

type SearchableParty={name:string;phone?:unknown;place?:unknown;tax_no?:unknown};
const normalizePartyText=(value:unknown)=>String(value??"").normalize("NFKC").toLowerCase().replace(/[०-९]/g,digit=>String("०१२३४५६७८९".indexOf(digit))).replace(/\s+/g," ").trim();
/** Full directory/report search; unlike the invoice suggestion helper it is not capped. */
export function searchParties<T extends SearchableParty>(parties:T[],search:string):T[]{
  const query=normalizePartyText(search);if(!query)return parties;
  const tokens=query.split(" "),compact=(text:string)=>text.replace(/[\s()+.\-]/g,"");
  return parties.filter(party=>{
    const text=[party.name,party.phone,party.place,party.tax_no].map(normalizePartyText).join(" ");
    return tokens.every(token=>text.includes(token)||(compact(token)!==""&&compact(text).includes(compact(token))));
  });
}
