// Draws the pictures of the newsletter templates (lib/reporter/templates.mjs) into
// public/reporter/, as PNGs at twice their shown size, with Playwright (see check/shots.mjs for where it comes from).
// They are fixed files, public like the rest of public/: email programs fetch them. Editions already sent keep pointing
// at these names, so a drawing that changes its meaning or size gets a new name; never remove a file.
// Run after changing a drawing:  node check/pictures.mjs
import { createRequire } from 'node:module'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const OUT = path.join(ROOT, 'public', 'reporter'), DRAWINGS = path.join(ROOT, 'lib', 'reporter', 'drawings')
const { chromium } = createRequire(path.join(process.env.PLAYWRIGHT || path.join(ROOT, '..', 'hilma'), 'package.json'))('playwright')

// ---- Picked: fruit. 1 to 4 go beside the stories after the lead, in turn
function picked() {
const g=(x,y,s,r,b)=>`<g transform="translate(${x} ${y}) rotate(${r}) scale(${s})">${b}</g>`
const P=(a,r)=>[Math.cos(a)*r,Math.sin(a)*r].map(v=>v.toFixed(1)).join(',')
const citrus=(rind,pith,fl,fl2)=>{let s=`<circle r="100" fill="${rind}"/><circle r="91" fill="${pith}"/>`;const n=10
 for(let i=0;i<n;i++){const a=i*2*Math.PI/n,d=Math.PI/n-.12;s+=`<path d="M${P(a,20)} L${P(a-d,72)} Q${P(a,86)} ${P(a+d,72)}Z" fill="${i%3?fl:fl2}" stroke="${i%3?fl:fl2}" stroke-width="9" stroke-linejoin="round"/><path d="M${P(a-.06,44)} L${P(a-.08,64)}" stroke="${pith}" stroke-width="3" stroke-linecap="round" opacity=".55"/>`}
 return s}
const leaf=(c,v)=>`<path d="M0,0 C18,-34 62,-42 92,-22 C70,10 28,18 0,0Z" fill="${c}"/><path d="M4,-1 C30,-12 56,-20 80,-21" stroke="${v}" stroke-width="3" fill="none" stroke-linecap="round"/>`
const PEAR='M0,-100 C28,-100 34,-70 38,-40 C44,-5 78,10 78,50 C78,85 45,104 0,104 C-45,104 -78,85 -78,50 C-78,10 -44,-5 -38,-40 C-34,-70 -28,-100 0,-100Z'
const seed=(x,y,r,c='#4a1a2c')=>`<path transform="translate(${x} ${y}) rotate(${r})" d="M0,-11 C7,-3 7,9 0,11 C-7,9 -7,-3 0,-11Z" fill="${c}"/>`
const pear=()=>`<path d="M0,-96 C2,-116 10,-126 18,-134" stroke="#6b3a1e" stroke-width="8" fill="none" stroke-linecap="round"/>${g(6,-112,.75,8,leaf('#1c7c54','#7fd1a0'))}<path d="${PEAR}" fill="#8fbf26"/><path d="${PEAR}" transform="translate(0 3) scale(.9)" fill="#fbf6cf"/><path d="M0,-70 L0,14" stroke="#e3dc9a" stroke-width="4" stroke-linecap="round"/><ellipse cy="46" rx="30" ry="34" fill="#efe7a8"/>${seed(-11,46,14)}${seed(11,46,-14)}`
const FIG='M0,-104 C8,-72 30,-52 54,-20 C80,15 78,62 48,86 C22,106 -22,106 -48,86 C-78,62 -80,15 -54,-20 C-30,-52 -8,-72 0,-104Z'
const fig=()=>{let s=`<path d="${FIG}" fill="#4b1d52"/><path d="${FIG}" transform="translate(0 4) scale(.89)" fill="#f7e6c4"/><path d="${FIG}" transform="translate(0 14) scale(.72)" fill="#e2355f"/><path d="${FIG}" transform="translate(0 28) scale(.34)" fill="#8e1540"/>`
 for(let i=0;i<30;i++){const a=i*2.4,r=26+(i%5)*6;s+=`<circle cx="${(Math.cos(a)*r).toFixed(1)}" cy="${(28+Math.sin(a)*r*1.05).toFixed(1)}" r="3.2" fill="#ffd9a0"/>`}return s}
const cherries=()=>`<path d="M-44,30 C-36,-30 -8,-70 26,-98 M48,44 C52,-10 44,-60 26,-98" stroke="#1c7c54" stroke-width="6" fill="none" stroke-linecap="round"/>${g(26,-98,.85,4,leaf('#1c7c54','#7fd1a0'))}<circle cx="-46" cy="52" r="46" fill="#c4123f"/><circle cx="50" cy="62" r="42" fill="#e2355f"/><path d="M-76,44 A32 32 0 0 1 -58,24" stroke="#ff9fb3" stroke-width="8" fill="none" stroke-linecap="round"/><path d="M22,56 A29 29 0 0 1 38,37" stroke="#ffc3cf" stroke-width="8" fill="none" stroke-linecap="round"/>`
const melon=()=>`<path d="M-104,-30 A104 104 0 0 0 104,-30Z" fill="#14694a"/><path d="M-94,-30 A94 94 0 0 0 94,-30Z" fill="#d6f0b8"/><path d="M-83,-30 A83 83 0 0 0 83,-30Z" fill="#ff5a5f"/>${[[-50,-8,20],[-18,-8,5],[18,-8,-5],[50,-8,-20],[-32,18,14],[0,24,0],[32,18,-14]].map(a=>seed(a[0],a[1],a[2],'#4a1a2c')).join('')}`
const kiwi=()=>{let s='<ellipse rx="100" ry="92" fill="#7a5230"/><ellipse rx="92" ry="84" fill="#a5d02e"/><ellipse rx="66" ry="60" fill="#86b81c"/>';for(let i=0;i<18;i++){const a=i*Math.PI/9,x=Math.cos(a)*47,y=Math.sin(a)*42;s+=`<ellipse cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" rx="7" ry="3.6" transform="rotate(${i*20} ${x.toFixed(1)} ${y.toFixed(1)})" fill="#2e2413"/>`}return s+'<ellipse rx="28" ry="24" fill="#f4f7cf"/>'}
const orange=()=>citrus('#ff8a1f','#fff0d2','#ff9d2e','#ffb347'), blood=()=>citrus('#f4642a','#ffe6d3','#d81e4a','#f04a4a'), lemon=()=>citrus('#ffc91f','#fffbe0','#ffdc4a','#ffe778')
const svg=(w,h,b,bg)=>`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${bg?`<rect width="${w}" height="${h}" fill="${bg}"/>`:''}${b}</svg>`
const PINK='#ffc9cf'
const art={
 f_top:svg(600,250,[g(44,196,1.02,-14,blood()),g(556,190,1.05,18,lemon()),g(190,150,.98,-16,pear()),g(438,150,.92,14,fig()),g(312,176,.95,0,cherries()),g(120,262,.5,0,kiwi()),g(388,262,.55,10,orange())].join(''),PINK),
 f_lead:svg(536,170,g(110,150,1.35,8,blood())+g(300,176,1.1,-10,orange())+g(446,142,1.25,24,lemon()),'#ffdcc2'),
 f_1:svg(150,150,g(75,80,.68,10,fig())),f_2:svg(150,150,g(75,66,.68,-10,melon())),f_3:svg(150,150,g(75,75,.68,-12,kiwi())),f_4:svg(150,150,g(72,88,.56,10,pear()))}
return art }

// ---- Line: a subway map. The red line leaves the masthead 44 px from the left, where the template's line goes on.
// turn-N: from the line before to line N (the template's palette, in order); the stops have no colour of a line
function line() {
const NAVY = '#13204f', LINES = ['#f2452f', '#00845c', '#1f74d6', '#cf2e7d'], [RED, GRN] = LINES
const svg=(w,h,b,bg)=>`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${bg?`<rect width="${w}" height="${h}" fill="${bg}"/>`:''}${b}</svg>`
const ln=(d,c)=>`<path d="${d}" fill="none" stroke="${c}" stroke-width="12" stroke-linejoin="round"/>`
const st=(x,y,r=9)=>`<circle cx="${x}" cy="${y}" r="${r}" fill="#ffffff" stroke="${NAVY}" stroke-width="5"/>`
const ic=(x,y,w,h,a=0)=>`<rect x="${x-w/2}" y="${y-h/2}" width="${w}" height="${h}" rx="${Math.min(w,h)/2}" fill="#ffffff" stroke="${NAVY}" stroke-width="5" transform="rotate(${a} ${x} ${y})"/>`
const art={l_top:svg(600,270,[
  ln('M-10,60 H150 Q162,60 170,68 L262,160 Q270,168 282,168 H620',"#69b7ff"),
  ln('M620,52 H420 Q408,52 400,60 L282,178 Q274,186 274,198 V236',"#ffb91a"),
  ln('M-10,214 H120 Q132,214 140,206 L300,46 Q308,38 308,26 V-10',GRN),
  ln('M620,228 H470 Q458,228 450,220 L370,140 Q362,132 350,132 H-10',"#ff9cc8"),
  ln('M520,-10 V84 Q520,96 512,104 L508,108 Q500,116 488,116 H164 Q152,116 144,124 L52,216 Q44,224 44,236 V290',RED),
  st(70,60),st(118,60),st(470,52),st(560,52),st(520,24),st(420,116),st(330,168),st(560,168),st(540,228),st(30,214),st(80,132),st(100,168),st(440,168),ic(274,236,40,18),
  ic(222,124,26,46),ic(346,124,26,46),ic(296,168,40,26)].join(''),NAVY)}
LINES.forEach((c, i) => { const from = LINES[(i + 3) % 4]
 art[`l_turn-${i + 1}`] = svg(600,150,ln('M44,-10 V20 Q44,32 52,40 L60,48 Q68,56 80,56 H620',from)+ln('M620,94 H80 Q68,94 60,102 L52,110 Q44,118 44,130 V160',c)+ic(300,75,28,64)+st(480,56)+st(420,94)+st(180,56)) })
art.l_stop = svg(26,26,`<circle cx="13" cy="13" r="10.500" fill="#ffffff" stroke="${NAVY}" stroke-width="5"/>`)
art['l_stop-big'] = svg(40,40,`<circle cx="20" cy="20" r="17.500" fill="#ffffff" stroke="${NAVY}" stroke-width="5"/>`)
return art }

// ---- Lights On: an apartment building at dusk. 1 to 4 are the windows beside the stories after the lead, in turn
function lights() {
const WALL='#1d2358',DK='#141944',FR='#f6d9c4'
const svg=(w,h,b,bg)=>`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${bg?`<rect width="${w}" height="${h}" fill="${bg}"/>`:''}${b}</svg>`
const grad=(id,a,b,c)=>`<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${a}"/>${c?`<stop offset=".55" stop-color="${b}"/><stop offset="1" stop-color="${c}"/>`:`<stop offset="1" stop-color="${b}"/>`}</linearGradient>`
const glow=(x,y,r,c='#fff3b8',o=.8)=>`<radialGradient id="g${x}${y}" gradientUnits="userSpaceOnUse" cx="${x}" cy="${y}" r="${r}"><stop offset="0" stop-color="${c}" stop-opacity="${o}"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></radialGradient><circle cx="${x}" cy="${y}" r="${r}" fill="url(#g${x}${y})"/>`
const cat=(x,y,s,c,flip=1)=>`<g transform="translate(${x} ${y}) scale(${s*flip} ${s})"><path d="M-22,0 C-30,-34 -16,-52 -4,-56 L-6,-78 L6,-68 L18,-68 L28,-78 L28,-54 C28,-44 22,-40 18,-38 C26,-24 26,-8 24,0Z" fill="${c}"/><path d="M-20,-4 C-44,-2 -46,-24 -36,-32" fill="none" stroke="${c}" stroke-width="8" stroke-linecap="round"/><circle cx="6" cy="-56" r="2.4" fill="#ffe27a"/><circle cx="18" cy="-56" r="2.4" fill="#ffe27a"/></g>`
const plant=(x,y,s,pot,lf)=>`<g transform="translate(${x} ${y}) scale(${s})">${[-62,-34,-8,18,44,66].map((r,i)=>`<path transform="translate(0 -30) rotate(${r})" d="M0,0 C-15,-22 -13,-52 0,-${70+(i%2)*14} C13,-52 15,-22 0,0Z" fill="${lf[i%lf.length]}"/>`).join('')}<path d="M-22,-34 H22 L16,0 H-16Z" fill="${pot}"/></g>`
const books=(x,y,a)=>{let o='';for(const [w,h,c] of a){o+=`<rect x="${x}" y="${y-h}" width="${w}" height="${h}" rx="1.5" fill="${c}"/>`;x+=w+1.5}return o}
const B=['#e8476a','#1f8a7a','#ffb52e','#2f4bb8','#fff1da','#b7265a']
const shelf=(x,y,n,k=0)=>books(x,y,Array.from({length:n},(_,i)=>[7+((i*5+k)%4)*2,28+((i*7+k)%5)*4,B[(i*5+k)%6]]))
// lead: someone reading in an armchair by a lamp
const room=svg(536,250,`<defs>${grad('r','#ffb14a','#ff8a5c')}</defs><rect width="536" height="250" rx="16" fill="${FR}"/><rect x="10" y="10" width="516" height="230" rx="8" fill="url(#r)"/>${glow(392,92,170)}
<rect x="30" y="76" width="150" height="6" fill="#8c2f4f"/><rect x="30" y="138" width="150" height="6" fill="#8c2f4f"/>${shelf(36,76,10)}${shelf(36,138,7,3)}${cat(160,138,.52,'#3b1746')}
<rect x="10" y="212" width="516" height="28" fill="#a92f58"/><ellipse cx="300" cy="222" rx="160" ry="11" fill="#ffc861"/>
<rect x="389" y="100" width="6" height="118" fill="#3b1746"/><path d="M366,104 L378,62 H406 L418,104Z" fill="#fff4c9"/><ellipse cx="392" cy="218" rx="22" ry="5" fill="#3b1746"/>
<path d="M228,216 V130 Q228,92 262,92 H288 Q318,92 318,130 V216Z" fill="#17716b"/><rect x="236" y="212" width="8" height="14" fill="#3b1746"/><rect x="326" y="212" width="8" height="14" fill="#3b1746"/>
<path d="M256,196 C250,150 258,130 280,130 C304,130 308,152 306,176 L304,196Z" fill="#fff1da"/>
<path d="M270,184 H336 Q350,184 350,198 V218 H334 V204 H270Z" fill="#2b2f78"/><path d="M332,214 H362 Q364,224 354,224 H332Z" fill="#e8476a"/>
<rect x="274" y="112" width="14" height="24" rx="6" fill="#b9694b"/><circle cx="284" cy="102" r="18" fill="#c97a58"/><path d="M264,108 C258,76 292,70 304,90 C294,90 286,94 282,102 C278,112 270,114 264,108Z" fill="#3b1746"/><circle cx="264" cy="88" r="10" fill="#3b1746"/>
<path d="M272,148 Q282,176 316,166" stroke="#ffd9a6" stroke-width="13" fill="none" stroke-linecap="round"/><circle cx="318" cy="165" r="7" fill="#c97a58"/><path d="M312,166 L306,136 L326,142 L346,132 L350,162 L330,170Z" fill="#e8476a"/><path d="M326,142 L330,170" stroke="#8c1f45" stroke-width="2.5"/>
<path d="M222,216 V168 Q222,154 236,154 Q248,154 248,168 V190 H322 Q334,190 334,202 V216Z" fill="#1f8a7a"/>
${plant(468,214,.78,'#fff1da',['#17716b','#1f8a7a','#0f5a56'])}<rect x="264" y="10" width="0" height="0"/>`)
const win=(id,a,b,inner,arch)=>{const o=arch?'M0,170 V70 A70 70 0 0 1 140,70 V170Z':'M10,0 H130 Q140,0 140,10 V160 Q140,170 130,170 H10 Q0,170 0,160 V10 Q0,0 10,0Z',n=arch?'M9,161 V70 A61 61 0 0 1 131,70 V161Z':'M9,9 H131 V161 H9Z'
 return svg(150,184,`<defs>${grad(id,a,b)}<clipPath id="c${id}"><path d="${n}"/></clipPath></defs><g transform="translate(5 2)"><path d="${o}" fill="${FR}"/><path d="${n}" fill="url(#${id})"/><g clip-path="url(#c${id})">${inner}</g><rect x="-5" y="166" width="150" height="12" rx="4" fill="${FR}"/></g>`)}
const sky=()=>{let s=`<defs>${grad('s','#27307a','#d9507f','#ffb36a')}</defs><rect width="600" height="330" fill="url(#s)"/>`
 for(const [x,y,r] of [[60,40,1.6],[140,82,1.2],[210,30,1.8],[330,56,1.3],[400,24,1.6],[560,60,1.6],[290,96,1.1],[90,120,1.2]])s+=`<circle cx="${x}" cy="${y}" r="${r}" fill="#ffe9c9"/>`
 s+=glow(486,82,90,'#ffe3a8',.55)+'<circle cx="486" cy="82" r="32" fill="#fff0c4"/>'
 const bl=(x,y,w,c,cols,on,wc)=>{let o=`<rect x="${x}" y="${y}" width="${w}" height="${330-y}" fill="${c}"/>`;const step=w/cols;let k=0;for(let yy=y+18;yy<300;yy+=30)for(let j=0;j<cols;j++,k++)o+=`<rect x="${(x+j*step+step/2-7).toFixed(1)}" y="${yy}" width="14" height="18" rx="2" fill="${on.includes(k%11)?wc[k%wc.length]:'#00000030'}"/>`;return o}
 const wc=['#ffd36b','#ff9e7a','#ffe7a6','#8fe0cf']
 s+=bl(-10,170,110,'#8d3a78',4,[1,4,6,9],wc)+bl(470,190,140,'#8d3a78',5,[0,3,7,8],wc)+bl(84,118,104,'#5a2f7c',4,[0,2,5,8,10],wc)+'<path d="M84,118 L136,84 L188,118Z" fill="#5a2f7c"/>'+bl(396,140,96,'#5a2f7c',3,[2,3,6,9],wc)
 s+=bl(200,166,84,'#3a2b75',3,[1,5,7],wc)+bl(300,120,82,'#3a2b75',3,[0,4,6,8],wc)+'<path d="M322,120 V92 H360 V120Z M318,92 L341,74 L364,92Z" fill="#3a2b75"/>'
 // our roof: a full-width parapet the letter hangs from
 s+=`<rect x="0" y="296" width="600" height="34" fill="${WALL}"/><rect x="0" y="288" width="600" height="10" fill="${FR}"/><rect x="96" y="238" width="34" height="52" fill="#b7265a"/><rect x="90" y="232" width="46" height="9" rx="2" fill="${FR}"/>${cat(236,289,.7,DK)}${plant(520,289,.62,'#e8476a',['#1f8a7a','#2fae98'])}${plant(556,289,.46,'#ffb52e',['#2fae98','#1f8a7a'])}`
 return svg(600,330,s)}
const street=svg(600,150,`<rect width="600" height="150" fill="${WALL}"/><rect y="0" width="600" height="8" fill="${FR}"/><rect y="126" width="600" height="24" fill="${DK}"/>${glow(300,66,60,'#ffd36b',.6)}
<path d="M262,126 V62 A38 38 0 0 1 338,62 V126Z" fill="${FR}"/><path d="M270,126 V62 A30 30 0 0 1 330,62 V126Z" fill="#e8476a"/><path d="M276,60 A24 24 0 0 1 324,60Z" fill="#ffe7a6"/><circle cx="320" cy="94" r="3.5" fill="#ffe7a6"/>
<path d="M44,40 H214 V126 H44Z" fill="#ffc45c"/><path d="M36,40 H222 L230,62 H28Z" fill="#1f8a7a"/>${[0,1,2,3].map(i=>`<path d="M${59+i*48},40 h23 l${2+i*1.5},22 h-25Z" fill="#fff1da"/>`).join('')}<rect x="44" y="112" width="170" height="4" fill="#8c2f4f"/>${shelf(54,112,13,2)}
<path d="M386,40 H556 V126 H386Z" fill="#ff9c78"/><path d="M378,40 H564 L572,62 H370Z" fill="#b7265a"/>${[0,1,2,3].map(i=>`<path d="M${401+i*48},40 h23 l${2+i*1.5},22 h-25Z" fill="#fff1da"/>`).join('')}${plant(424,126,.62,'#2f4bb8',['#17716b','#1f8a7a'])}${plant(470,126,.72,'#fff1da',['#17716b','#0f5a56'])}${plant(518,126,.58,'#ffb52e',['#1f8a7a','#17716b'])}`)
const art={w_top:sky(),w_room:room,
 w_1:win('a','#ff8fa3','#ffc07a',`${glow(100,30,70)}<rect x="98.500" y="0" width="3" height="26" fill="#5a1f52"/><path d="M80,44 A20 20 0 0 1 120,44Z" fill="#5a1f52"/><rect x="9" y="146" width="122" height="16" fill="#b7265a"/>${cat(58,147,1.15,'#3b1746')}<circle cx="106" cy="138" r="9" fill="#2f4bb8"/><path d="M97,138 Q84,152 74,145" stroke="#2f4bb8" stroke-width="2.5" fill="none"/>`),
 w_2:win('b','#8fe0cf','#e9f3b0',`${plant(70,162,1.35,'#e8476a',['#17716b','#1f8a7a','#0f5a56'])}`,true),
 w_3:win('d','#ffcf5e','#ff9f5a',`${glow(70,30,90)}<rect x="9" y="68" width="122" height="5" fill="#8c2f4f"/><rect x="9" y="122" width="122" height="5" fill="#8c2f4f"/>${shelf(16,68,8,1)}${shelf(16,122,6,4)}<circle cx="106" cy="108" r="13" fill="#2f4bb8"/><path d="M96,122 H116 M106,121 V122" stroke="#3b1746" stroke-width="4"/>${plant(38,162,.42,'#fff1da',['#17716b','#1f8a7a'])}${shelf(66,162,6,2)}`),
 w_4:win('e','#ffb3c1','#ff7f7a',`${glow(70,64,80)}<rect x="68.500" y="0" width="3" height="42" fill="#3b1746"/><path d="M46,66 A24 24 0 0 1 94,66Z" fill="#fff4c9"/><rect x="20" y="124" width="100" height="8" rx="3" fill="#3b1746"/><rect x="66" y="130" width="8" height="34" fill="#3b1746"/><path d="M36,106 H56 V116 Q56,124 46,124 Q36,124 36,116Z" fill="#1f8a7a"/><path d="M56,110 q9,0 6,7 q-2,3 -7,2" stroke="#1f8a7a" stroke-width="3" fill="none"/><path d="M84,106 H104 V116 Q104,124 94,124 Q84,124 84,116Z" fill="#ffd36b"/>`,true),
 w_street:street}
return art }

// ---- Catalog: a library's card catalog, one drawer open
function catalog() {
const DARK = '#0c4f45', BRASS = '#ffd36b'
const svg = (w, h, b, bg) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${bg ? `<rect width="${w}" height="${h}" fill="${bg}"/>` : ''}${b}</svg>`
const C = ['#17806f', '#ff7a5c', '#17806f', '#ffb3c1', '#1f9a86', '#8fd0ff', '#17806f', '#1f9a86', '#ffc24a']
const pull = (x, y, k = 1, c = BRASS) => `<path d="M${x - 13 * k},${y} h${26 * k} a${13 * k},${11 * k} 0 0 1 ${-26 * k},0Z" fill="${c}"/><rect x="${x - 15 * k}" y="${y - 3 * k}" width="${30 * k}" height="${4 * k}" rx="${2 * k}" fill="#c98f1e"/>`
const label = (x, y, w, h) => `<rect x="${x - w / 2 - 3}" y="${y - 3}" width="${w + 6}" height="${h + 6}" rx="4" fill="${BRASS}"/><rect x="${x - w / 2}" y="${y}" width="${w}" height="${h}" rx="2" fill="#fffdf6"/><rect x="${x - w / 2 + 7}" y="${y + h / 2 - 2}" width="${w * 0.55}" height="4" rx="2" fill="#17443d"/>`
const drawer = (x, y, c) => `<rect x="${x}" y="${y}" width="92" height="68" rx="6" fill="${c}"/>${label(x + 46, y + 13, 52, 16)}${pull(x + 46, y + 46, 1, c === '#ffc24a' ? '#fff0c2' : BRASS)}`
const wall = (rows, at, skip = () => false) => { let o = '', n = 0; for (let r = 0; r < rows; r++) for (let c = 0; c < 6; c++, n++) if (!skip(r, c)) o += drawer(9 + c * 98, at + r * 74, C[(c * 4 + r * 7 + 1) % 9]); return o }
// the open drawer stands out over its neighbours: its cards behind, its front below them, larger
const card = (x, y, w, h, tab, c, at) => `<path d="M${x},${y + 14} H${x + at} l5,-14 h${tab} l5,14 H${x + w} V${y + h} H${x}Z" fill="${c}"/>`
const open = `<rect x="296" y="92" width="196" height="120" rx="6" fill="#083a33"/>
${card(312, 34, 164, 150, 40, '#8fd0ff', 104)}${card(308, 52, 172, 140, 40, '#ffb3c1', 14)}${card(304, 72, 180, 130, 40, '#ffc24a', 66)}${card(300, 92, 188, 120, 44, '#fffdf6', 12)}
<rect x="312" y="122" width="150" height="3" fill="#ff7a5c"/><rect x="312" y="133" width="164" height="2" fill="#a9d8ee"/><rect x="312" y="143" width="164" height="2" fill="#a9d8ee"/>
<rect x="280" y="152" width="228" height="96" rx="9" fill="#ff7a5c"/><rect x="280" y="152" width="228" height="7" rx="3.500" fill="#ffa48d"/>${label(394, 172, 104, 26)}${pull(394, 218, 1.5)}`
return { c_top: svg(600, 262, wall(3, 22) + open, DARK), c_end: svg(600, 82, wall(1, 7), DARK) } }

// ---- Press: the letter comes off a printing press. The sheet leaves the picture from 24 to 576, 4% in from each side,
// where the template's own sheet goes on
function press() {
const INK = '#1d2147', RED = '#f2553d', BLUE = '#3f8cff', SKY = '#a9d5ff', SUN = '#ffc93c', PAPER = '#ffffff'
const svg = (w, h, b, bg) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${bg ? `<rect width="${w}" height="${h}" fill="${bg}"/>` : ''}${b}</svg>`
const gear = (x, y, r, n, c, hub) => { let o = ''; for (let i = 0; i < n; i++) o += `<rect x="${x - r * 0.17}" y="${y - r * 1.2}" width="${r * 0.34}" height="${r * 0.5}" rx="2" transform="rotate(${i * 360 / n} ${x} ${y})" fill="${c}"/>`; return `${o}<circle cx="${x}" cy="${y}" r="${r}" fill="${c}"/><circle cx="${x}" cy="${y}" r="${r * 0.55}" fill="${hub}"/><circle cx="${x}" cy="${y}" r="${r * 0.2}" fill="${c}"/>` }
const roll = (y, h, c, light, x = 62) => `<rect x="${x - 22}" y="${y + h / 2 - 6}" width="${644 - 2 * x}" height="12" fill="${INK}"/><rect x="${x}" y="${y}" width="${600 - 2 * x}" height="${h}" rx="9" fill="${c}"/><rect x="${x + 12}" y="${y + 7}" width="${576 - 2 * x}" height="6" rx="3" fill="${light}"/>`
// the type on the plate: a headline, columns, a picture
const block = (x, y, w, h, c) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="2" fill="${c}"/>`
const cols = (x, y, n, c) => { let o = ''; for (let i = 0; i < n; i++) for (let k = 0; k < 5; k++) o += block(x + i * 62, y + k * 8, k === 4 ? 32 : 52, 4, c); return o }
const plate = block(92, 100, 190, 13, SKY) + block(92, 119, 130, 13, SKY) + cols(92, 141, 3, SKY) + `<rect x="300" y="98" width="106" height="83" rx="3" fill="${SKY}"/><circle cx="378" cy="121" r="10" fill="${SUN}"/><path d="M300,181 V164 L330,134 L356,162 L372,148 L406,181Z" fill="${RED}"/>` + block(424, 100, 84, 11, SKY) + cols(424, 120, 1, SKY) + block(424, 164, 84, 17, RED)
const can = (x, c, drip) => `<rect x="${x}" y="16" width="52" height="34" rx="3" fill="${PAPER}"/><rect x="${x}" y="25" width="52" height="16" fill="${c}"/><ellipse cx="${x + 26}" cy="16" rx="26" ry="6" fill="${INK}"/><ellipse cx="${x + 26}" cy="16" rx="21" ry="4" fill="${c}"/><path d="M${x + drip},18 v15 a4.500,4.500 0 0 0 9,0 v-15Z" fill="${c}"/>`
const top = `<rect x="18" y="62" width="46" height="188" rx="12" fill="${INK}"/><rect x="536" y="62" width="46" height="188" rx="12" fill="${INK}"/>
${can(96, RED, 8)}${can(158, BLUE, 32)}${can(220, SUN, 14).replace(/#ffc93c/g, '#ff9ec2')}
<rect x="60" y="50" width="480" height="12" rx="4" fill="${INK}"/>
${roll(66, 24, RED, '#ff8f7c')}
<rect x="40" y="84" width="520" height="110" fill="${INK}"/><rect x="62" y="88" width="476" height="102" rx="10" fill="#2a56c6"/>${plate}
${roll(198, 26, SUN, '#ffe08a').replace(`fill="${SUN}"`, 'fill="#ff9ec2"').replace('#ffe08a', '#ffc6db')}
<rect x="24" y="226" width="552" height="44" fill="${PAPER}"/><rect x="24" y="226" width="552" height="7" fill="#d5dcf0"/>
<rect x="10" y="212" width="580" height="16" rx="8" fill="${INK}"/>
${gear(41, 92, 24, 9, RED, SUN)}${gear(41, 156, 30, 11, SKY, INK)}${gear(559, 92, 24, 9, SKY, INK)}${gear(559, 156, 30, 11, RED, SUN)}
<path d="M541,58 L566,18" stroke="${INK}" stroke-width="8" stroke-linecap="round"/><circle cx="568" cy="15" r="11" fill="${RED}"/>`
// the end of the sheet, cut; then the papers, folded and tied, ready to go
let cut = 'M24,0 H576 V10'; for (let i = 0; i < 46; i++) cut += ` l-6,${i % 2 ? -8 : 8} l-6,0`.replace(' l-6,0', '').replace('l-6', 'l-12'); cut += 'Z'
const fold = (x, y, w, c) => `<rect x="${x}" y="${y}" width="${w}" height="17" rx="8" fill="${PAPER}"/><rect x="${x + w - 26}" y="${y}" width="26" height="17" rx="3" fill="${PAPER}"/><rect x="${x + 16}" y="${y + 5}" width="${w * 0.42}" height="3" rx="1.500" fill="${c}"/><rect x="${x + 16}" y="${y + 10}" width="${w * 0.7}" height="2.500" rx="1.200" fill="#b9c2dc"/><rect x="${x + 4}" y="${y + 16}" width="${w - 6}" height="2" fill="#c9d1e6"/>`
const pile = (x, n, w, cs) => { let o = ''; for (let i = 0; i < n; i++) o += fold(x + (i % 3) * 3, 136 - 19 * (i + 1), w, cs[i % cs.length]); return `${o}<rect x="${x + w * 0.5}" y="${136 - 19 * n - 2}" width="6" height="${19 * n + 2}" fill="${RED}"/><path d="M${x + w * 0.5 + 3},${136 - 19 * n - 2} c-20,-20 -34,-4 0,0 c34,-4 20,-20 0,0Z" fill="none" stroke="${RED}" stroke-width="5" stroke-linejoin="round"/>` }
const end = `<path d="${cut}" fill="${PAPER}"/><rect x="0" y="136" width="600" height="14" fill="${INK}"/>${pile(52, 3, 150, [INK, RED, BLUE])}${pile(224, 4, 160, [BLUE, INK, RED])}${pile(408, 2, 146, [RED, INK])}`
return { p_top: svg(600, 270, top, SUN), p_end: svg(600, 150, end, SUN) } }

// ---- the thumbs under every story (lib/reporter/votes.mjs): for dark text and for light, in outline and filled
function thumbs() {
  const shape = 'M7 10v12M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z'     // Lucide, thumbs-up
  const out = {}
  for (const way of ['up', 'down']) for (const [ground, ink, hole] of [['dark', '#2b2f3a', '#ffffff'], ['light', '#fff3da', '#1d2358']]) for (const on of [false, true])
    out[`t_${way}-${ground}${on ? '-on' : ''}`] = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><g${way === 'down' ? ' transform="rotate(180 12 12)"' : ''} fill="none" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" stroke="${ink}"><path d="${shape}"${on ? ` fill="${ink}"` : ''}/>${on ? `<path d="M7 11.500v9" stroke="${hole}"/>` : ''}</g></svg>`
  return out
}

fs.mkdirSync(OUT, { recursive: true })
fs.mkdirSync(DRAWINGS, { recursive: true })
// every gradient in one <defs>, as the rules for a designer's drawing ask (lib/reporter/logo.mjs)
const oneDefs = svg => {
  const g = svg.match(/<(linear|radial)Gradient\b[\s\S]*?<\/\1Gradient>/g) || []
  const rest = svg.replace(/ (fill|stroke)="(#[0-9a-f]{6})([0-9a-f]{2})"/gi, (m, k, c, a) => ` ${k}="${c}" ${k}-opacity="${(parseInt(a, 16) / 255).toFixed(3)}"`).replace(/<(linear|radial)Gradient\b[\s\S]*?<\/\1Gradient>/g, '').replace(/<\/?defs>/g, '')
  return g.length ? rest.replace(/^<svg[^>]*>/, m => `${m}<defs>${g.join('')}</defs>`) : rest
}
const NAMES = { f: 'picked', l: 'line', w: 'lights', c: 'catalog', p: 'press', t: 'thumb' }
const browser = await chromium.launch()
try {
  const page = await browser.newPage({ deviceScaleFactor: 2 })
  for (const [key, svg] of Object.entries({ ...picked(), ...line(), ...lights(), ...catalog(), ...press(), ...thumbs() })) {
    const [, width, height] = svg.match(/width="(\d+)" height="(\d+)"/).map(Number)
    await page.setViewportSize({ width, height })
    await page.setContent(`<body style="margin:0">${svg.replace('<svg ', '<svg style="display:block" ')}</body>`)
    const name = `${NAMES[key[0]]}-${key.slice(2)}.png`
    // the headers' drawings themselves: a designer asked to change a header starts from them (lib/reporter/edition.mjs)
    if (key.slice(2) === 'top') fs.writeFileSync(path.join(DRAWINGS, name.replace('.png', '.svg')), oneDefs(svg))
    await page.screenshot({ path: path.join(OUT, name), omitBackground: true })
    console.log(`public/reporter/${name}  ${width}x${height}`)
  }
} finally { await browser.close() }
