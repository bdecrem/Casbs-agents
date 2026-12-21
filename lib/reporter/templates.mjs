// The five designs to choose from. Bart, Dec 21: keep Index and Front page, drop Margins and Tiles, and add three that
// are "more lively and colorful, but still professional and modern": Picked, Line and Lights On, from his mockups' round
// that day. Index and Front page came on Dec 17 from the Workshop's own designs (hilma misc/newsletter.zip). All are in
// the template language (email.mjs), so each is drawn on the newsletter's real edition: the lead story (is_lead), the
// second one (is_feature), the rest, with the name, number and date. They are fixed: no model draws them, so they cost
// nothing and come at once; once one is chosen, change_design works on it like any design. A newsletter that started
// from a dropped one keeps it: a design holds its own copy of the template.
//
// The rules of email hold (email.mjs): no <style> or @media (columns sit side by side with flex-wrap where there is
// room, and stack on a phone; programs without flex stack them too), no linked fonts (the stacks name a font first and
// fall back to the reader's own). The pictures of the new three are fixed files in public/reporter/, drawn by
// check/pictures.mjs; {{turn}} (1 to 4) in an address picks a story's picture. Everything reads with pictures off.
import { picture } from './pictures.mjs'

const SANS = "'Instrument Sans',-apple-system,'Helvetica Neue',Helvetica,Arial,sans-serif"
const SERIF = "'Source Serif 4',Georgia,'Times New Roman',serif"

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

// ---- Index: a deep green masthead, the lead set large, the rest an index with the source beside each
const INDEX = frame('#dcebe4', '#ffffff', `<tr><td bgcolor="#0c4a3e" style="background-color:#0c4a3e;padding:40px 32px 36px 32px;font-family:${SANS};">
<p style="margin:0 0 6px 0;font-size:14px;line-height:20px;color:#ffd36b;">{{date}} &middot; No. {{number}}</p>
<p style="margin:0;font-size:{{#if long_name}}40px;line-height:44px{{else}}44px;line-height:48px{{/if}};overflow-wrap:anywhere;font-weight:600;letter-spacing:-0.015em;color:#ffffff;">{{newsletter}}</p>
<p style="margin:10px 0 0 0;font-size:15px;line-height:22px;color:#c4e0d6;">{{subject}}</p>
</td></tr>
{{#if has_opening}}<tr><td style="padding:36px 32px 0 32px;font-family:${SANS};">${paras('opening', 'margin:0 0 14px 0;font-size:16px;line-height:25px;color:#3d3b37;')}</td></tr>{{/if}}
{{#each sections}}{{#if many_sections}}<tr><td style="padding:36px 32px 0 32px;font-family:${SANS};"><p style="margin:0;font-size:15px;line-height:22px;font-weight:600;color:#0b6a55;">{{title}}</p></td></tr>{{/if}}
{{#each items}}{{#if is_lead}}<tr><td style="padding:36px 32px 24px 32px;font-family:${SANS};">
<p style="margin:0 0 14px 0;font-family:${SERIF};font-size:30px;line-height:36px;font-weight:600;letter-spacing:-0.01em;color:#1d1b18;"><a href="{{link}}" style="color:#1d1b18;text-decoration:none;">{{headline}}</a></p>
${authors('#7a756c')}${paras('summary', 'margin:0 0 14px 0;font-size:16px;line-height:25px;color:#3d3b37;')}${lines('#3d3b37', '#1d1b18')}${coverage('#3d3b37', '#0b6a55')}
<p style="margin:0;font-size:14px;line-height:20px;color:#7a756c;">${meta('#7a756c', '#0b6a55')}</p>
</td></tr>{{else}}<tr><td style="padding:0 32px;font-family:${SANS};">
<div style="border-top:1px solid {{#if is_feature}}#1d1b18{{else}}#e3ded4{{/if}};display:flex;flex-wrap:wrap;">
<div style="flex:0 0 150px;padding:18px 16px 0 0;font-size:13px;line-height:20px;color:#7a756c;">{{source}}{{#if date}}<br>{{date}}{{/if}}</div>
<div style="flex:1 1 300px;padding:18px 0 18px 0;">
<p style="margin:0 0 4px 0;font-size:17px;line-height:24px;font-weight:600;"><a href="{{link}}" style="color:#1d1b18;text-decoration:none;">{{headline}}</a></p>
${authors('#7a756c')}${paras('summary', 'margin:0 0 6px 0;font-size:15px;line-height:22px;color:#3d3b37;')}${lines('#3d3b37', '#1d1b18')}${coverage('#3d3b37', '#0b6a55')}
</div></div></td></tr>{{/if}}{{/each}}{{/each}}
<tr><td style="padding:0 32px;"><div style="border-top:1px solid #e3ded4;font-size:0;line-height:0;">&nbsp;</div></td></tr>
{{#if has_closing}}<tr><td style="padding:28px 32px 0 32px;font-family:${SANS};">${paras('closing', 'margin:0 0 14px 0;font-size:16px;line-height:25px;color:#3d3b37;')}</td></tr>{{/if}}
<tr><td style="padding:28px 32px 40px 32px;font-family:${SANS};"><p style="margin:0;font-size:13px;line-height:20px;color:#7a756c;">{{newsletter}}, No. {{number}}, {{date}}. From your reporter in the Workshop.</p></td></tr>`)

// ---- Front page: a newspaper front; the lead large in a serif, the second story on an orange band, the rest in two
// columns
const FRONT = frame('#ffffff', '#ffffff', `<tr><td style="padding:44px 32px 0 32px;font-family:${SANS};">
<p style="margin:0;font-family:${SERIF};font-size:{{#if long_name}}40px;line-height:44px{{else}}52px;line-height:56px{{/if}};overflow-wrap:anywhere;font-weight:400;letter-spacing:-0.02em;color:#141414;">{{newsletter}}</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:14px;"><tr>
<td style="border-top:3px solid #141414;padding-top:10px;font-family:${SANS};font-size:14px;line-height:20px;color:#141414;">{{date}}</td>
<td align="right" style="border-top:3px solid #141414;padding-top:10px;font-family:${SANS};font-size:14px;line-height:20px;color:#6b6b6b;">No. {{number}}</td>
</tr></table>
</td></tr>
{{#if has_opening}}<tr><td style="padding:28px 32px 0 32px;font-family:${SANS};">${paras('opening', `margin:0 0 14px 0;font-family:${SERIF};font-size:18px;line-height:28px;color:#333333;`)}</td></tr>{{/if}}
{{#each sections}}{{#if many_sections}}<tr><td style="padding:32px 32px {{#if is_first}}0{{else}}20px{{/if}} 32px;font-family:${SANS};"><p style="margin:0;padding-top:10px;border-top:1px solid #141414;font-size:15px;line-height:22px;font-weight:600;color:#141414;">{{title}}</p></td></tr>{{/if}}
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

// ---- Picked: every story is a piece of fruit, its source and date on the fruit's sticker; the lead on peach over a row
// of citrus, the first section's other stories left and right in turn, later sections two by two on lime
const ROUND = "'Avenir Next',Avenir,'Segoe UI','Trebuchet MS',Arial,sans-serif"
const PLUM = '#3a0f2b', MAUVE = '#7b4a68'
const sticker = bg => `{{#if source}}<p style="margin:0 0 12px 0;font-size:13px;line-height:18px;font-weight:600;"><span style="display:inline-block;background-color:${bg};color:#ffffff;border-radius:14px;padding:5px 14px;">{{source}}{{#if date}}, {{date}}{{/if}}</span></p>{{/if}}`
const headline = (size, line, c, more = '') => `<p style="margin:0 0 10px 0;${more}font-size:${size}px;line-height:${line}px;font-weight:700;letter-spacing:-0.015em;"><a href="{{link}}" style="color:${c};text-decoration:none;">{{headline}}</a></p>`
const PICKED = frame('#ffe9ea', '#ffffff', `<tr><td bgcolor="#ffc9cf" style="background-color:#ffc9cf;padding:38px 32px 0 32px;font-family:${ROUND};">
<p style="margin:0;font-size:{{#if long_name}}40px;line-height:44px{{else}}60px;line-height:60px{{/if}};overflow-wrap:anywhere;font-weight:800;letter-spacing:-0.04em;color:${PLUM};">{{newsletter}}</p>
<p style="margin:12px 0 0 0;font-size:16px;line-height:24px;font-weight:500;color:${PLUM};">No. {{number}}, picked {{date}}</p>
</td></tr>
<tr><td bgcolor="#ffc9cf" style="background-color:#ffc9cf;"><img src="${picture('picked-top')}" width="600" alt="" style="display:block;width:100%;height:auto;border:0;"></td></tr>
{{#if has_opening}}<tr><td style="padding:34px 32px 10px 32px;font-family:${ROUND};">${paras('opening', `margin:0 0 14px 0;font-size:19px;line-height:29px;color:${PLUM};`)}</td></tr>{{/if}}
{{#each sections}}{{#if is_first}}{{#each items}}{{#if is_lead}}<tr><td style="padding:16px 16px 20px 16px;font-family:${ROUND};"><div style="background-color:#ffdcc2;border-radius:28px;overflow:hidden;">
<div style="padding:28px 28px 0 28px;">{{#if many_sections}}<p style="margin:0 0 20px 0;font-size:28px;line-height:32px;font-weight:800;letter-spacing:-0.025em;color:${PLUM};">{{title}}</p>{{/if}}
${sticker('#c4123f')}${headline(33, 38, PLUM)}
${authors('#6d2f4c')}${paras('summary', `margin:0 0 12px 0;font-size:17px;line-height:26px;color:${PLUM};`)}${lines(PLUM, PLUM)}${coverage(PLUM, PLUM)}</div>
<img src="${picture('picked-lead')}" width="568" alt="" style="display:block;width:100%;height:auto;border:0;margin-top:18px;"></div></td></tr>{{else}}<tr><td style="padding:20px 32px 24px 32px;font-family:${ROUND};"><div style="display:flex;flex-wrap:wrap;{{#if is_even}}flex-direction:row-reverse;{{/if}}gap:12px 28px;align-items:center;">
<div style="flex:0 0 150px;"><img src="${picture('picked-{{turn}}')}" width="150" height="150" alt="" style="display:block;border:0;"></div>
<div style="flex:1 1 300px;">${sticker('{{tint}}')}${headline(22, 28, PLUM)}
${authors(MAUVE)}${paras('summary', `margin:0 0 12px 0;font-size:16px;line-height:25px;color:${PLUM};`)}${lines(PLUM, PLUM)}${coverage(PLUM, PLUM)}</div>
</div></td></tr>{{/if}}{{/each}}{{else}}<tr><td style="padding:12px 16px 8px 16px;font-family:${ROUND};"><div style="background-color:#e6f3bd;border-radius:28px;padding:28px 28px 14px 28px;">
<p style="margin:0 0 20px 0;font-size:28px;line-height:32px;font-weight:800;letter-spacing:-0.025em;color:${PLUM};">{{title}}</p>
<div style="display:flex;flex-wrap:wrap;gap:8px 28px;">{{#each items}}<div style="flex:1 1 210px;padding-bottom:14px;"><img src="${picture('picked-{{turn}}')}" width="130" height="130" alt="" style="display:block;border:0;margin:0 0 14px -10px;">
${sticker('{{tint}}')}${headline(20, 26, PLUM)}
${authors(PLUM)}${paras('summary', `margin:0 0 12px 0;font-size:15px;line-height:23px;color:${PLUM};`)}${lines(PLUM, PLUM)}${coverage(PLUM, PLUM)}</div>{{/each}}</div>
</div></td></tr>{{/if}}{{/each}}
{{#if has_closing}}<tr><td style="padding:26px 32px 0 32px;font-family:${ROUND};">${paras('closing', `margin:0 0 12px 0;font-size:16px;line-height:25px;color:${PLUM};`)}</td></tr>{{/if}}
<tr><td style="padding:22px 32px 44px 32px;font-family:${ROUND};"><p style="margin:0;font-size:13px;line-height:20px;color:${MAUVE};">{{newsletter}}, No. {{number}}. Picked for you by your reporter in the Workshop.</p></td></tr>`)

// ---- Line: a subway map. One line runs from the masthead to the end with a stop per story; each section is a line of
// its own colour ({{color}}, the palette in order; the turn pictures are drawn in the same four), and other coverage of a
// story is a change. The line stands 38 to 50 px from the left on every screen: the wide pictures are cut off at the
// right on a phone instead of shrinking (max-width:none). A stop's row holds only the date, which never wraps, so the
// line meets the stop.
const GROT = "'Helvetica Neue',Helvetica,Arial,sans-serif"
const NAVY = '#13204f', SLATE = '#56608c', PALE = '#eef2ff', RED = '#f2452f'
const cell = (w, c) => `<td width="${w}"${c ? ` bgcolor="${c}"` : ''} style="width:${w}px;${c ? `background-color:${c};` : ''}font-size:0;line-height:0;">&nbsp;</td>`
const row = cells => `<tr><td style="padding:0;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;table-layout:fixed;"><tr>${cells}</tr></table></td></tr>`
const along = (c, pad, body) => row(`${cell(38)}${cell(12, c)}${cell(14)}<td style="padding:${pad};font-family:${GROT};">${body}</td>`)
const stop = (name, size) => row(`<td width="64" style="width:64px;"><img src="${picture(name)}" width="${size}" height="${size}" alt="" style="display:block;border:0;margin-left:${44 - size / 2}px;"></td><td style="padding:0 32px 0 20px;font-family:${GROT};font-size:14px;line-height:20px;font-weight:700;color:${NAVY};">{{date}}</td>`)
const across = (name, h, bg) => `<tr><td bgcolor="${bg}" style="padding:0;background-color:${bg};"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;table-layout:fixed;"><tr><td style="padding:0;"><div style="overflow:hidden;height:${h}px;"><img src="${picture(name)}" width="600" height="${h}" alt="" style="display:block;border:0;width:600px;max-width:none;"></div></td></tr></table></td></tr>`
const LINE = frame('#d5defa', PALE, `${across('line-top', 270, NAVY)}
<tr><td bgcolor="${NAVY}" style="padding:0;background-color:${NAVY};"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;table-layout:fixed;"><tr>${cell(38)}${cell(12, RED)}${cell(14)}<td style="padding:10px 24px 34px 20px;font-family:${GROT};">
<p style="margin:0;font-size:{{#if long_name}}40px;line-height:44px{{else}}58px;line-height:58px{{/if}};overflow-wrap:anywhere;font-weight:700;letter-spacing:-0.045em;color:#ffffff;">{{newsletter}}</p>
<p style="margin:14px 0 0 0;font-size:16px;line-height:24px;color:#cfd8ff;">No. {{number}}, {{date}}</p></td></tr></table></td></tr>
${along(RED, '32px 32px 10px 20px', `{{#if has_opening}}${paras('opening', `margin:0 0 14px 0;font-size:19px;line-height:28px;color:${NAVY};`)}{{else}}&nbsp;{{/if}}`)}
{{#each sections}}{{#if is_first}}{{else}}${across('line-turn-{{turn}}', 150, PALE)}{{/if}}
{{#if many_sections}}${along('{{color}}', '4px 32px 24px 20px', '<p style="margin:0;font-size:20px;line-height:26px;font-weight:700;letter-spacing:-0.01em;"><span style="display:inline-block;background-color:{{color}};color:#ffffff;border-radius:8px;padding:6px 14px;font-size:20px;line-height:26px;font-weight:700;">{{title}}</span></p>')}{{/if}}
{{#each items}}{{#if is_lead}}${stop('line-stop-big', 40)}{{else}}${stop('line-stop', 26)}{{/if}}
${along('{{color}}', '6px 32px 34px 20px', `{{#if is_lead}}${headline(34, 38, NAVY)}{{else}}${headline(22, 27, NAVY)}{{/if}}
{{#if source}}<p style="margin:0 0 2px 0;font-size:14px;line-height:20px;font-weight:700;color:${SLATE};">{{source}}</p>{{/if}}${authors(SLATE)}
${paras('summary', 'margin:0 0 12px 0;font-size:16px;line-height:25px;color:#27315c;')}${lines('#27315c', NAVY)}
{{#if has_coverage}}<div style="background-color:#ffd566;border-radius:10px;padding:12px 16px 6px 16px;margin-top:16px;">{{#each coverage}}<p style="margin:0 0 6px 0;font-size:15px;line-height:22px;color:${NAVY};">Change here for <a href="{{link}}" style="color:${NAVY};font-weight:700;text-decoration:underline;">{{title}}</a>{{#if source}}, {{source}}{{/if}}</p>{{/each}}</div>{{/if}}`)}{{/each}}
{{#if is_last}}${row(`${cell(26)}<td width="36" bgcolor="{{color}}" style="width:36px;height:12px;background-color:{{color}};font-size:0;line-height:0;">&nbsp;</td><td style="font-size:0;line-height:0;">&nbsp;</td>`)}{{/if}}{{/each}}
<tr><td style="padding:22px 32px 44px 84px;font-family:${GROT};">${paras('closing', `margin:0 0 14px 0;font-size:16px;line-height:25px;color:${NAVY};`)}
<p style="margin:0;font-size:13px;line-height:20px;color:${SLATE};">{{newsletter}}, No. {{number}}. From your reporter in the Workshop.</p></td></tr>`)

// ---- Lights On: an apartment building at dusk, from the roof to the street; every story is a lit window, the lead a
// whole room with someone reading in it
const BOOK = "Charter,'Iowan Old Style',Georgia,serif"
const WALL = '#1d2358', NIGHT = '#141944', STONE = '#f6d9c4', LAMP = '#ffcf6b', MOON = '#c3c9f2', CREAM = '#fff3e6'
const seen = `<p style="margin:0 0 10px 0;font-size:14px;line-height:21px;color:${LAMP};">{{source}}{{#if date}}{{#if source}}, {{/if}}{{date}}{{/if}}</p>${authors(MOON)}`
const LIGHTS = frame(NIGHT, WALL, `<tr><td style="padding:0;"><img src="${picture('lights-top')}" width="600" alt="" style="display:block;width:100%;height:auto;border:0;"></td></tr>
<tr><td style="padding:14px 32px 30px 32px;font-family:${ROUND};">
<p style="margin:0;font-family:${BOOK};font-size:{{#if long_name}}40px;line-height:44px{{else}}58px;line-height:60px{{/if}};overflow-wrap:anywhere;font-weight:700;letter-spacing:-0.035em;color:${LAMP};">{{newsletter}}</p>
<p style="margin:10px 0 0 0;font-size:16px;line-height:24px;color:${MOON};">No. {{number}}, {{date}}</p>
{{#if has_opening}}<div style="padding-top:22px;">${paras('opening', `margin:0 0 10px 0;font-size:18px;line-height:29px;color:${CREAM};`)}</div>{{/if}}</td></tr>
{{#each sections}}{{#if many_sections}}<tr><td style="padding:0 0 26px 0;"><div style="background-color:${STONE};padding:9px 32px;font-family:${BOOK};font-size:20px;line-height:26px;font-weight:700;color:${WALL};">{{title}}</div></td></tr>{{/if}}
{{#each items}}{{#if is_lead}}<tr><td style="padding:0 32px 30px 32px;font-family:${ROUND};"><img src="${picture('lights-room')}" width="536" alt="" style="display:block;width:100%;height:auto;border:0;margin-bottom:26px;">
${headline(32, 38, CREAM, `font-family:${BOOK};`)}${seen}${paras('summary', 'margin:0 0 12px 0;font-size:17px;line-height:26px;color:#e6e6f8;')}${lines(MOON, CREAM)}${coverage(MOON, LAMP)}</td></tr>{{else}}<tr><td style="padding:10px 32px 30px 32px;font-family:${ROUND};"><div style="display:flex;flex-wrap:wrap;gap:18px 28px;">
<div style="flex:0 0 150px;"><img src="${picture('lights-{{turn}}')}" width="150" height="184" alt="" style="display:block;border:0;"></div>
<div style="flex:1 1 300px;">${headline(22, 28, CREAM, `font-family:${BOOK};`)}${seen}${paras('summary', 'margin:0 0 12px 0;font-size:16px;line-height:25px;color:#e6e6f8;')}${lines(MOON, CREAM)}${coverage(MOON, LAMP)}</div>
</div></td></tr>{{/if}}{{/each}}{{/each}}
{{#if has_closing}}<tr><td style="padding:6px 32px 20px 32px;font-family:${ROUND};">${paras('closing', `margin:0 0 12px 0;font-size:16px;line-height:26px;color:${CREAM};`)}</td></tr>{{/if}}
<tr><td style="padding:0;"><img src="${picture('lights-street')}" width="600" alt="" style="display:block;width:100%;height:auto;border:0;"></td></tr>
<tr><td bgcolor="${NIGHT}" style="background-color:${NIGHT};padding:18px 32px 40px 32px;font-family:${ROUND};"><p style="margin:0;font-size:13px;line-height:20px;color:${MOON};">{{newsletter}}, No. {{number}}. From your reporter in the Workshop.</p></td></tr>`)

// in the order shown; line: what it is, for the people choosing; palette: the colours given to the sections in turn
// ({{color}}) and to the stories after the lead ({{tint}})
export const TEMPLATES = [
  { key: 'picked', name: 'Picked', line: 'Every story is a piece of fruit, with the source and date on its sticker. Pink, peach and lime.', palette: ['#4b1d52', '#14694a', '#7a4a22', '#4d6b12'], template: PICKED },
  { key: 'line', name: 'Line', line: 'A subway map: one line runs through the letter with a stop for each story, and each section has its own color.', palette: [RED, '#00845c', '#1f74d6', '#cf2e7d'], template: LINE },
  { key: 'lights', name: 'Lights On', line: 'An apartment building at dusk: every story is a lit window, from the roof down to the street.', palette: [LAMP], template: LIGHTS },
  { key: 'index', name: 'Index', line: 'A deep green masthead, the lead story large, then the rest as an index with the source beside each.', palette: ['#0b6a55'], template: INDEX },
  { key: 'front', name: 'Front page', line: 'Set like a newspaper front: the lead large, the next story on an orange band, the rest in two columns.', palette: ['#141414'], template: FRONT },
]
