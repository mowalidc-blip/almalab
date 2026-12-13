import { readFile, writeFile, rename } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const load = async p => JSON.parse(await readFile(path.join(root,p),'utf8'));
const fixture = await load('data/fixtures.json');
const reviewed = await load('data/egypt-roster-reviewed.json');
const dict = await load('data/arabic-names.v1.json');
if (dict.provider !== 'LiveScore' || dict.namespace !== 'livescore') throw new Error('Wrong name ID namespace');
const norm = s => String(s || '').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().match(/[a-z0-9]+/g)?.join(' ') || '';
const candidate = new Map();
const eligible = Object.fromEntries(Object.entries(reviewed).map(([team,v])=>[team,new Map()]));
for (const [club,item] of Object.entries(reviewed)) {
  for (const r of item.names) {
    const k=norm(r.en.replace(/\s+\([^)]*\)$/,''));const source=r.source || item.source;
    if (!k || !/^[\p{Script=Arabic}\s.'’\-]+$/u.test(r.ar) || !/^https:\/\//.test(source)) continue;
    const map=eligible[club]; const values=map.get(k) || []; values.push({ar:r.ar,source,shirt:r.shirt}); map.set(k,values);
  }
}
for (const m of fixture.matches.filter(m=>m.comp==='egyptian-premier-league' && /^\d+$/.test(String(m.id)))) {
  let d; try { d=await load(`data/match-details/${m.id}.json`); } catch(e) { if(e.code==='ENOENT') continue; throw e; }
  for (const t of [...(d.lineups?.teams || []), ...(d.previous_lineups?.sides || [])]) {
    if (!['home','away'].includes(t.side)) continue;
    const e=eligible[m[t.side]?.name_en]; if (!e) continue;
    for (const p of [...(t.starters || []),...(t.bench || [])]) {
      const id=String(p.id || ''); if(!id || Object.hasOwn(dict.players,id)) continue;
      const rows=[...new Set([norm(p.full_name),norm(p.name)].filter(Boolean))].flatMap(k=>e.get(k)||[])
        .filter(r=>r.shirt==null || Number(p.shirt)===r.shirt);
      if (!rows.length || new Set(rows.map(r=>r.ar)).size!==1) continue;
      const aliases=candidate.get(id) || new Map(); aliases.set(rows[0].ar,rows[0].source);candidate.set(id,aliases);
    }
  }
}
let count=0;
for (const [id,rows] of candidate) if(rows.size===1){ const [[ar,source]]=rows; dict.players[id]={ar,source,tier:'verified'}; count++; }
console.log(`egypt-dictionary verified additions=${count}`);
if (count) {dict.players=Object.fromEntries(Object.entries(dict.players).sort(([a],[b])=>a.localeCompare(b,'en')));const f=path.join(root,'data/arabic-names.v1.json'); await writeFile(f+'.tmp',JSON.stringify(dict,null,2)+'\n'); await rename(f+'.tmp',f);}
