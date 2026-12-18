// The four designs to choose from. Bart, Dec 17: "in misc/newsletter.zip we have 4 new design templates ... DO NOT use
// Letter and Riso ... this is for the Reporter agent, and it replaces the 4 current templates." Index, Front page,
// Margins and Tiles, from the Workshop's own designs (hilma misc/newsletter.zip), written in the template language
// (email.mjs) so each is drawn on the newsletter's real edition: the lead story (is_lead), the second one (is_feature),
// the rest, with the name, number and date. They are fixed: no model draws them, so they cost nothing and come at once;
// once one is chosen, change_design works on it like any design.
//
// What changed from the files in the zip, because email.mjs refuses it or the edition has no such thing: no <style> or
// @media (columns sit side by side with flex-wrap where there is room, and stack on a phone; programs without flex stack
// them too), no linked fonts (the stacks name Instrument Sans and Source Serif 4 first and fall back to the reader's
// own), the sample's big figures, margin notes and calendar come from what an edition has (the second story, its
// labelled lines, the closing paragraphs), and the footer has no unsubscribe links of its own.
const SANS = "'Instrument Sans',-apple-system,'Helvetica Neue',Helvetica,Arial,sans-serif"
const SERIF = "'Source Serif 4',Georgia,'Times New Roman',serif"
const ISERIF = "'Instrument Serif',Georgia,'Times New Roman',serif"

const frame = (page, card, rows) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:${page};">
<tr><td align="center" style="padding:${page === card ? '0' : '24px 0'};">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background-color:${card};">
${rows}
</table>
</td></tr>
</table>`
const meta = (c, link) => `{{source}}{{#if date}} &middot; {{date}}{{/if}}${link ? `{{#if link}} &middot; <a href="{{link}}" style="color:${link};text-decoration:underline;">Read</a>{{/if}}` : ''}`
const authors = c => `{{#if authors}}<p style="margin:0 0 8px 0;font-size:14px;line-height:20px;color:${c};">{{authors}}</p>{{/if}}`
const lines = (ink, label) => `{{#if has_lines}}{{#each lines}}<p style="margin:0 0 8px 0;font-size:15px;line-height:23px;color:${ink};"><strong style="color:${label};">{{label}}:</strong> {{text}}</p>{{/each}}{{/if}}`
const coverage = (ink, link) => `{{#if has_coverage}}{{#each coverage}}<p style="margin:0 0 6px 0;font-size:14px;line-height:21px;color:${ink};">Also: <a href="{{link}}" style="color:${link};text-decoration:underline;">{{title}}</a>{{#if source}}, {{source}}{{/if}}</p>{{/each}}{{/if}}`
const paras = (list, style) => `{{#each ${list}}}<p style="${style}">{{text}}</p>{{/each}}`

// ---- Index: the Workshop's House look on top, the lead set large, the rest an index with the source beside each
const INDEX = frame('#ecebe8', '#ffffff', `<tr><td bgcolor="#1d1e21" style="background-color:#1d1e21;padding:40px 32px 36px 32px;font-family:${SANS};">
<p style="margin:0 0 6px 0;font-size:14px;line-height:20px;color:#ee9459;">{{date}} &middot; No. {{number}}</p>
<p style="margin:0;font-size:34px;line-height:40px;font-weight:500;letter-spacing:-0.015em;color:#efeeec;">{{newsletter}}</p>
<p style="margin:10px 0 0 0;font-size:15px;line-height:22px;color:#a5a4a0;">{{subject}}</p>
</td></tr>
{{#if has_opening}}<tr><td style="padding:36px 32px 0 32px;font-family:${SANS};">${paras('opening', 'margin:0 0 14px 0;font-size:16px;line-height:25px;color:#3d3b37;')}</td></tr>{{/if}}
{{#each sections}}{{#if many_sections}}<tr><td style="padding:36px 32px 0 32px;font-family:${SANS};"><p style="margin:0;font-size:15px;line-height:22px;font-weight:600;color:#9a4a17;">{{title}}</p></td></tr>{{/if}}
{{#each items}}{{#if is_lead}}<tr><td style="padding:36px 32px 24px 32px;font-family:${SANS};">
<p style="margin:0 0 14px 0;font-family:${SERIF};font-size:30px;line-height:36px;font-weight:600;letter-spacing:-0.01em;color:#1d1b18;"><a href="{{link}}" style="color:#1d1b18;text-decoration:none;">{{headline}}</a></p>
${authors('#7a756c')}${paras('summary', 'margin:0 0 14px 0;font-size:16px;line-height:25px;color:#3d3b37;')}${lines('#3d3b37', '#1d1b18')}${coverage('#3d3b37', '#9a4a17')}
<p style="margin:0;font-size:14px;line-height:20px;color:#7a756c;">${meta('#7a756c', '#9a4a17')}</p>
</td></tr>{{else}}<tr><td style="padding:0 32px;font-family:${SANS};">
<div style="border-top:1px solid {{#if is_feature}}#1d1b18{{else}}#e3ded4{{/if}};display:flex;flex-wrap:wrap;">
<div style="flex:0 0 150px;padding:18px 16px 0 0;font-size:13px;line-height:20px;color:#7a756c;">{{source}}{{#if date}}<br>{{date}}{{/if}}</div>
<div style="flex:1 1 300px;padding:18px 0 18px 0;">
<p style="margin:0 0 4px 0;font-size:17px;line-height:24px;font-weight:600;"><a href="{{link}}" style="color:#1d1b18;text-decoration:none;">{{headline}}</a></p>
${authors('#7a756c')}${paras('summary', 'margin:0 0 6px 0;font-size:15px;line-height:22px;color:#3d3b37;')}${lines('#3d3b37', '#1d1b18')}${coverage('#3d3b37', '#9a4a17')}
</div></div></td></tr>{{/if}}{{/each}}{{/each}}
<tr><td style="padding:0 32px;"><div style="border-top:1px solid #e3ded4;font-size:0;line-height:0;">&nbsp;</div></td></tr>
{{#if has_closing}}<tr><td style="padding:28px 32px 0 32px;font-family:${SANS};">${paras('closing', 'margin:0 0 14px 0;font-size:16px;line-height:25px;color:#3d3b37;')}</td></tr>{{/if}}
<tr><td style="padding:28px 32px 40px 32px;font-family:${SANS};"><p style="margin:0;font-size:13px;line-height:20px;color:#7a756c;">{{newsletter}}, No. {{number}}, {{date}}. From your reporter in the Workshop.</p></td></tr>`)

// ---- Front page: a newspaper front; the lead large in a serif, the second story on an orange band, the rest in two
// columns
const FRONT = frame('#ffffff', '#ffffff', `<tr><td style="padding:44px 32px 0 32px;font-family:${SANS};">
<p style="margin:0;font-family:${SERIF};font-size:52px;line-height:56px;font-weight:400;letter-spacing:-0.02em;color:#141414;">{{newsletter}}</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:14px;"><tr>
<td style="border-top:3px solid #141414;padding-top:10px;font-family:${SANS};font-size:14px;line-height:20px;color:#141414;">{{date}}</td>
<td align="right" style="border-top:3px solid #141414;padding-top:10px;font-family:${SANS};font-size:14px;line-height:20px;color:#6b6b6b;">No. {{number}}</td>
</tr></table>
</td></tr>
{{#if has_opening}}<tr><td style="padding:28px 32px 0 32px;font-family:${SANS};">${paras('opening', `margin:0 0 14px 0;font-family:${SERIF};font-size:18px;line-height:28px;color:#333333;`)}</td></tr>{{/if}}
{{#each sections}}{{#if many_sections}}<tr><td style="padding:32px 32px 0 32px;font-family:${SANS};"><p style="margin:0;padding-top:10px;border-top:1px solid #141414;font-size:15px;line-height:22px;font-weight:600;color:#141414;">{{title}}</p></td></tr>{{/if}}
<tr><td style="padding:0 9px;font-family:${SANS};"><div style="display:flex;flex-wrap:wrap;">
{{#each items}}{{#if is_lead}}<div style="flex:1 1 100%;padding:36px 23px 36px 23px;">
<p style="margin:0 0 16px 0;font-family:${SERIF};font-size:34px;line-height:40px;font-weight:600;letter-spacing:-0.015em;color:#141414;"><a href="{{link}}" style="color:#141414;text-decoration:none;">{{headline}}</a></p>
${authors('#6b6b6b')}${paras('summary', `margin:0 0 16px 0;font-family:${SERIF};font-size:18px;line-height:28px;color:#333333;`)}${lines('#333333', '#141414')}${coverage('#333333', '#141414')}
<p style="margin:0;font-size:14px;line-height:20px;color:#6b6b6b;">${meta('#6b6b6b', '#141414')}</p>
</div>{{else}}{{#if is_feature}}<div style="flex:1 1 100%;background-color:#f0703a;padding:34px 23px 32px 23px;margin-bottom:36px;">
<p style="margin:0 0 12px 0;font-family:${SERIF};font-size:30px;line-height:36px;font-weight:400;letter-spacing:-0.015em;color:#141414;"><a href="{{link}}" style="color:#141414;text-decoration:none;">{{headline}}</a></p>
${authors('#141414')}${paras('summary', 'margin:0 0 10px 0;font-size:17px;line-height:25px;color:#141414;')}${lines('#141414', '#141414')}${coverage('#141414', '#141414')}
<p style="margin:0;font-size:14px;line-height:20px;color:#141414;">{{source}}{{#if date}} &middot; {{date}}{{/if}}</p>
</div>{{else}}<div style="flex:1 1 236px;padding:0 23px 28px 23px;">
<p style="margin:0 0 6px 0;font-family:${SERIF};font-size:20px;line-height:26px;font-weight:600;"><a href="{{link}}" style="color:#141414;text-decoration:none;">{{headline}}</a></p>
${authors('#6b6b6b')}${paras('summary', 'margin:0 0 6px 0;font-size:15px;line-height:22px;color:#333333;')}${lines('#333333', '#141414')}${coverage('#333333', '#141414')}
<p style="margin:0;font-size:13px;line-height:20px;color:#6b6b6b;">{{source}}{{#if date}} &middot; {{date}}{{/if}}</p>
</div>{{/if}}{{/if}}{{/each}}
</div></td></tr>{{/each}}
{{#if has_closing}}<tr><td style="padding:4px 32px 0 32px;font-family:${SANS};"><div style="border-top:1px solid #141414;padding-top:16px;">${paras('closing', 'margin:0 0 10px 0;font-size:15px;line-height:23px;color:#141414;')}</div></td></tr>{{/if}}
<tr><td style="padding:36px 32px 44px 32px;font-family:${SANS};"><p style="margin:0;font-size:13px;line-height:20px;color:#6b6b6b;">{{newsletter}}, No. {{number}}. Picked for you by your reporter in the Workshop.</p></td></tr>`)

// ---- Margins: highlighter and margin notes; each story's labelled lines in the margin beside it, the second story in
// a green box
const DASH = `<tr><td style="padding:0 32px;"><div style="border-top:2px dashed #d6d1c7;font-size:0;line-height:0;">&nbsp;</div></td></tr>`
const NOTE = `<div style="flex:0 0 150px;padding:4px 0 22px 0;">{{#if has_lines}}{{#each lines}}<p style="margin:0 0 10px 0;border-left:3px solid {{#if is_lead}}#f97316{{else}}#3b82f6{{/if}};padding:2px 0 2px 12px;font-family:${ISERIF};font-style:italic;font-size:18px;line-height:23px;color:{{#if is_lead}}#c2410c{{else}}#1d4ed8{{/if}};">{{label}}: {{text}}</p>{{/each}}{{/if}}</div>`
const MARGINS = frame('#ffffff', '#ffffff', `<tr><td style="padding:44px 32px 8px 32px;font-family:${SANS};">
<p style="margin:0 0 10px 0;font-size:15px;line-height:20px;color:#5c5852;">{{date}} &middot; No. {{number}}</p>
<p style="margin:0;font-family:${SERIF};font-size:50px;line-height:56px;font-weight:400;letter-spacing:-0.02em;color:#1d1b18;">{{newsletter_start}} <span style="background-color:#fff06a;padding:0 6px;border-radius:4px;font-family:${ISERIF};font-style:italic;color:#1d1b18;">{{newsletter_end}}</span></p>
</td></tr>
<tr><td style="padding:22px 32px 0 32px;"><div style="border-top:2px dashed #d6d1c7;font-size:0;line-height:0;">&nbsp;</div></td></tr>
{{#if has_opening}}<tr><td style="padding:28px 32px 0 32px;font-family:${SANS};">${paras('opening', 'margin:0 0 14px 0;font-size:17px;line-height:26px;color:#3b3833;')}</td></tr>{{/if}}
{{#each sections}}{{#if many_sections}}<tr><td style="padding:28px 32px 0 32px;font-family:${SANS};"><p style="margin:0;font-family:${ISERIF};font-style:italic;font-size:24px;line-height:30px;color:#1d1b18;">{{title}}</p></td></tr>{{/if}}
{{#each items}}{{#if is_feature}}<tr><td style="padding:8px 32px 30px 32px;font-family:${SANS};">
<div style="background-color:#eef7d9;border-radius:14px;padding:22px 24px;">
<p style="margin:0 0 8px 0;font-family:${SERIF};font-size:28px;line-height:38px;color:#1d1b18;"><a href="{{link}}" style="color:#1d1b18;text-decoration:none;"><span style="background-color:#c8f169;padding:0 6px;border-radius:4px;">{{headline}}</span></a></p>
${authors('#5c5852')}${paras('summary', 'margin:0 0 8px 0;font-size:16px;line-height:24px;color:#1d1b18;')}${lines('#1d1b18', '#1d1b18')}${coverage('#1d1b18', '#1d1b18')}
<p style="margin:0;font-size:13px;line-height:20px;color:#5c5852;">{{source}}{{#if date}} &middot; {{date}}{{/if}}</p>
</div></td></tr>
${DASH}{{else}}<tr><td style="padding:{{#if is_lead}}30px{{else}}24px{{/if}} 32px 0 32px;font-family:${SANS};"><div style="display:flex;flex-wrap:wrap;">
<div style="flex:1 1 300px;padding:0 26px 18px 0;">
{{#if is_lead}}<p style="margin:0 0 14px 0;font-family:${SERIF};font-size:30px;line-height:37px;font-weight:600;letter-spacing:-0.015em;color:#1d1b18;"><a href="{{link}}" style="color:#1d1b18;text-decoration:none;">{{headline}}</a></p>
${authors('#5c5852')}${paras('summary', 'margin:0 0 14px 0;font-size:17px;line-height:26px;color:#3b3833;')}
<p style="margin:0;font-size:14px;line-height:20px;color:#5c5852;">{{source}}{{#if date}} &middot; {{date}}{{/if}}{{#if link}} &middot; <a href="{{link}}" style="color:#c2410c;text-decoration:underline;font-weight:600;">Read</a>{{/if}}</p>
{{else}}<p style="margin:0 0 4px 0;font-family:${SERIF};font-size:21px;line-height:27px;font-weight:600;"><a href="{{link}}" style="color:#1d1b18;text-decoration:none;">{{headline}}</a></p>
${authors('#5c5852')}${paras('summary', 'margin:0 0 4px 0;font-size:15px;line-height:23px;color:#3b3833;')}
<p style="margin:0;font-size:13px;line-height:20px;color:#5c5852;">{{source}}{{#if date}} &middot; {{date}}{{/if}}</p>{{/if}}
${coverage('#3b3833', '#c2410c')}
</div>${NOTE}</div></td></tr>{{/if}}{{/each}}{{/each}}
{{#if has_closing}}<tr><td style="padding:12px 32px 0 32px;font-family:${SANS};"><div style="border:1.5px solid #1d1b18;border-radius:12px;padding:16px 18px 6px 18px;">${paras('closing', 'margin:0 0 10px 0;font-size:15px;line-height:23px;color:#1d1b18;')}</div></td></tr>{{/if}}
<tr><td style="padding:30px 32px 44px 32px;font-family:${SANS};"><p style="margin:0;font-size:13px;line-height:20px;color:#5c5852;">{{newsletter}}, No. {{number}}. Picked for you by your reporter in the Workshop.</p></td></tr>`)

// ---- Tiles: rounded tiles in soft colours, the lead on blue, the others side by side, each in the next colour ({{tint}})
const TILE_TEXT = `${authors('#2a2c30')}${paras('summary', 'margin:0 0 10px 0;font-size:15px;line-height:22px;color:#17181a;')}${lines('#17181a', '#17181a')}${coverage('#17181a', '#17181a')}
<p style="margin:0;font-size:13px;line-height:19px;color:#17181a;">{{source}}{{#if date}} &middot; {{date}}{{/if}}</p>`
const TILES = frame('#ffffff', '#ffffff', `<tr><td style="padding:40px 28px 22px 28px;font-family:${SANS};">
<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:16px;"><tr>
<td bgcolor="#9cc4ff" width="14" height="14" style="width:14px;height:14px;background-color:#9cc4ff;border-radius:50%;font-size:0;line-height:0;">&nbsp;</td><td width="6" style="font-size:0;">&nbsp;</td><td bgcolor="#c8f169" width="14" height="14" style="width:14px;height:14px;background-color:#c8f169;border-radius:50%;font-size:0;line-height:0;">&nbsp;</td><td width="6" style="font-size:0;">&nbsp;</td><td bgcolor="#ffb59a" width="14" height="14" style="width:14px;height:14px;background-color:#ffb59a;border-radius:50%;font-size:0;line-height:0;">&nbsp;</td><td width="6" style="font-size:0;">&nbsp;</td><td bgcolor="#ffd85c" width="14" height="14" style="width:14px;height:14px;background-color:#ffd85c;border-radius:50%;font-size:0;line-height:0;">&nbsp;</td>
</tr></table>
<p style="margin:0;font-size:48px;line-height:52px;font-weight:700;letter-spacing:-0.03em;color:#17181a;">{{newsletter}}</p>
<p style="margin:10px 0 0 0;font-size:16px;line-height:22px;color:#5b5e63;">{{date}} &middot; No. {{number}}. {{subject}}</p>
</td></tr>
{{#if has_opening}}<tr><td style="padding:0 28px 12px 28px;font-family:${SANS};">${paras('opening', 'margin:0 0 12px 0;font-size:16px;line-height:25px;color:#2a2c30;')}</td></tr>{{/if}}
{{#each sections}}{{#if many_sections}}<tr><td style="padding:14px 28px 10px 28px;font-family:${SANS};"><p style="margin:0;font-size:20px;line-height:26px;font-weight:700;letter-spacing:-0.01em;color:#17181a;">{{title}}</p></td></tr>{{/if}}
<tr><td style="padding:0 22px;font-family:${SANS};"><div style="display:flex;flex-wrap:wrap;">
{{#each items}}{{#if is_lead}}<div style="flex:1 1 100%;margin:0 6px 12px 6px;background-color:#dce9ff;border-radius:24px;padding:30px 30px 28px 30px;">
<p style="margin:0 0 10px 0;font-size:14px;line-height:20px;font-weight:600;color:#1f4fbf;">{{source}}{{#if date}} &middot; {{date}}{{/if}}</p>
<p style="margin:0 0 12px 0;font-family:${SERIF};font-size:31px;line-height:37px;font-weight:600;letter-spacing:-0.015em;color:#17181a;"><a href="{{link}}" style="color:#17181a;text-decoration:none;">{{headline}}</a></p>
${authors('#2a2c30')}${paras('summary', 'margin:0 0 16px 0;font-size:16px;line-height:25px;color:#2a2c30;')}${lines('#2a2c30', '#17181a')}${coverage('#2a2c30', '#1f4fbf')}
{{#if link}}<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin-top:4px;"><tr><td bgcolor="#17181a" style="background-color:#17181a;border-radius:999px;padding:10px 18px;font-size:15px;line-height:18px;font-weight:600;"><a href="{{link}}" style="color:#ffffff;text-decoration:none;">Read</a></td></tr></table>{{/if}}
</div>{{else}}<div style="flex:1 1 230px;margin:0 6px 12px 6px;background-color:{{tint}};border-radius:24px;padding:24px 24px 22px 24px;">
<p style="margin:0 0 8px 0;font-family:${SERIF};{{#if is_feature}}font-size:26px;line-height:31px;{{else}}font-size:21px;line-height:27px;{{/if}}font-weight:600;"><a href="{{link}}" style="color:#17181a;text-decoration:none;">{{headline}}</a></p>
${TILE_TEXT}
</div>{{/if}}{{/each}}
</div></td></tr>{{/each}}
{{#if has_closing}}<tr><td style="padding:0 28px;font-family:${SANS};"><div style="border:2px solid #ececea;border-radius:24px;padding:20px 24px 10px 24px;">${paras('closing', 'margin:0 0 10px 0;font-size:15px;line-height:22px;color:#17181a;')}</div></td></tr>{{/if}}
<tr><td style="padding:30px 32px 44px 32px;font-family:${SANS};"><p style="margin:0;font-size:13px;line-height:20px;color:#5b5e63;">{{newsletter}}, No. {{number}}. From your reporter in the Workshop.</p></td></tr>`)

// in the order shown; line: what it is, for the people choosing; palette: the colours given to the sections in turn
// ({{color}}) and to the stories after the lead ({{tint}})
export const TEMPLATES = [
  { key: 'index', name: 'Index', line: 'A dark masthead, the lead story large, then the rest as an index with the source beside each.', palette: ['#9a4a17'], template: INDEX },
  { key: 'front', name: 'Front page', line: 'Set like a newspaper front: the lead large, the next story on an orange band, the rest in two columns.', palette: ['#141414'], template: FRONT },
  { key: 'margins', name: 'Margins', line: 'Highlighter and handwritten notes: each story\'s key lines in the margin beside it.', palette: ['#c2410c'], template: MARGINS },
  { key: 'tiles', name: 'Tiles', line: 'Rounded tiles in soft colors: the lead on blue, the others side by side.', palette: ['#d9f59b', '#ffd9cb', '#ffe98a'], template: TILES },
]
