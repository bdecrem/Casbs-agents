// The five designs to choose from. Bart, Dec 21: three "more lively and colorful, but still professional and modern"
// (Picked, Line, Lights On), then of the two kept from before, Index and Front page: "those two older designs totally
// clash with our three new ones. redo them - they can be the more 'nuts and bolts' ones but they should still fit." So
// Catalog and Press took their places the same day. All five are one family, and a sixth must fit it: a drawn picture on
// top, flat shapes in rich colours on a tinted ground, bold type, and one idea carried from the masthead to the end.
//
// All are in the template language (email.mjs), so each is drawn on the newsletter's real edition: the lead story
// (is_lead), the second one (is_feature), the rest, with the name, number and date. They are fixed: no model draws them,
// so they cost nothing and come at once; once one is chosen, change_design works on it like any design. A newsletter
// that started from a dropped one (Index, Front page, Margins, Tiles) keeps it: a design holds its own copy.
//
// The rules of email hold (email.mjs): no <style> or @media, no flex (Gmail keeps display:flex and drops the rest of it:
// Bart, Dec 22, saw Catalog's sources run into the headlines there), so columns are inline blocks (beside, halves below),
// side by side where there is room and stacked on a phone; no linked fonts (the stacks name a font first and
// fall back to the reader's own). The pictures are fixed files in public/reporter/, drawn by check/pictures.mjs;
// {{turn}} (1 to 4) in an address picks a story's picture. Everything reads with pictures off.
import { picture } from './pictures.mjs'


const frame = (page, card, rows) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:${page};">
<tr><td align="center" style="padding:${page === card ? '0' : '24px 0'};">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background-color:${card};">
${rows}
</table>
</td></tr>
</table>`
const authors = c => `{{#if authors}}<p style="margin:0 0 8px 0;font-size:14px;line-height:20px;color:${c};">{{authors}}</p>{{/if}}`
const lines = (ink, label) => `{{#if has_lines}}{{#each lines}}<p style="margin:0 0 8px 0;font-size:15px;line-height:23px;color:${ink};"><strong style="color:${label};">{{label}}:</strong> {{text}}</p>{{/each}}{{/if}}`
const coverage = (ink, link) => `{{#if has_coverage}}{{#each coverage}}<p style="margin:0 0 6px 0;font-size:14px;line-height:21px;color:${ink};">Also: <a href="{{link}}" style="color:${link};text-decoration:underline;">{{title}}</a>{{#if source}}, {{source}}{{/if}}</p>{{/each}}{{/if}}`
// columns: inline blocks with nothing between them, not even a line break (font-size:0 for programs that put one in).
// beside: a narrow one of a fixed width, a gap, and the text, which goes under it on a phone; the three widths add up to
// the space there is. half: one of two equal ones, or the full width for a story with no neighbour; the calc makes it the full width where the space is under 420, and a
// program that drops the calc shows them one under the other.
const beside = (style, [w, gap, rest], a, b, { align = 'top', aStyle = '', own = '' } = {}) => `<div style="font-size:0;${style}"><div style="display:inline-block;vertical-align:${align};width:${w}px;${own}${aStyle}">${a}</div><div style="display:inline-block;width:${gap}px;font-size:0;line-height:0;">&nbsp;</div><div style="display:inline-block;vertical-align:${align};width:100%;max-width:${rest}px;${own}">${b}</div></div>`
const half = (pad, body, alone = 'is_alone') => `<div style="display:inline-block;vertical-align:top;box-sizing:border-box;min-width:{{#if ${alone}}}100%{{else}}50%{{/if}};max-width:100%;width:calc((420px - 100%) * 999);padding:${pad};">${body}</div>`
const paras = (list, style) => `{{#each ${list}}}<p style="${style}">{{text}}</p>{{/each}}`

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
<img src="${picture('picked-lead')}" width="568" alt="" style="display:block;width:100%;height:auto;border:0;margin-top:18px;"></div></td></tr>{{else}}<tr><td style="padding:20px 32px 24px 32px;font-family:${ROUND};">${beside('text-align:left;{{#if is_even}}direction:rtl;{{/if}}', [150, 28, 358], `<img src="${picture('picked-{{turn}}')}" width="150" height="150" alt="" style="display:block;border:0;">`, `${sticker('{{tint}}')}${headline(22, 28, PLUM)}
${authors(MAUVE)}${paras('summary', `margin:0 0 12px 0;font-size:16px;line-height:25px;color:${PLUM};`)}${lines(PLUM, PLUM)}${coverage(PLUM, PLUM)}`, { align: 'middle', own: 'direction:ltr;', aStyle: 'padding-bottom:12px;' })}</td></tr>{{/if}}{{/each}}{{else}}<tr><td style="padding:12px 16px 8px 16px;font-family:${ROUND};"><div style="background-color:#e6f3bd;border-radius:28px;padding:28px 14px 14px 14px;">
<p style="margin:0 0 20px 0;padding:0 14px;font-size:28px;line-height:32px;font-weight:800;letter-spacing:-0.025em;color:${PLUM};">{{title}}</p>
<div style="font-size:0;">{{#each items}}${half('0 14px 22px 14px', `<img src="${picture('picked-{{turn}}')}" width="130" height="130" alt="" style="display:block;border:0;margin:0 0 14px 0;">
${sticker('{{tint}}')}${headline(20, 26, PLUM)}
${authors(PLUM)}${paras('summary', `margin:0 0 12px 0;font-size:15px;line-height:23px;color:${PLUM};`)}${lines(PLUM, PLUM)}${coverage(PLUM, PLUM)}`)}{{/each}}</div>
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
${headline(32, 38, CREAM, `font-family:${BOOK};`)}${seen}${paras('summary', 'margin:0 0 12px 0;font-size:17px;line-height:26px;color:#e6e6f8;')}${lines(MOON, CREAM)}${coverage(MOON, LAMP)}</td></tr>{{else}}<tr><td style="padding:10px 32px 30px 32px;font-family:${ROUND};">${beside('', [150, 28, 358], `<img src="${picture('lights-{{turn}}')}" width="150" height="184" alt="" style="display:block;border:0;">`, `${headline(22, 28, CREAM, `font-family:${BOOK};`)}${seen}${paras('summary', 'margin:0 0 12px 0;font-size:16px;line-height:25px;color:#e6e6f8;')}${lines(MOON, CREAM)}${coverage(MOON, LAMP)}`, { aStyle: 'padding-bottom:18px;' })}</td></tr>{{/if}}{{/each}}{{/each}}
{{#if has_closing}}<tr><td style="padding:6px 32px 20px 32px;font-family:${ROUND};">${paras('closing', `margin:0 0 12px 0;font-size:16px;line-height:26px;color:${CREAM};`)}</td></tr>{{/if}}
<tr><td style="padding:0;"><img src="${picture('lights-street')}" width="600" alt="" style="display:block;width:100%;height:auto;border:0;"></td></tr>
<tr><td bgcolor="${NIGHT}" style="background-color:${NIGHT};padding:18px 32px 40px 32px;font-family:${ROUND};"><p style="margin:0;font-size:13px;line-height:20px;color:${MOON};">{{newsletter}}, No. {{number}}. From your reporter in the Workshop.</p></td></tr>`)

// ---- Catalog: a library's card catalog, and the plainest to scan. Each section is a drawer with its label, the lead is
// an index card, the rest a list with the source beside each
const PINE = '#0c4f45', MOSS = '#48665f', FOREST = '#17332d'
const drawer = `<div style="background-color:{{color}};border-radius:8px;padding:10px 12px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
<td><span style="display:inline-block;background-color:#fffdf6;border:3px solid #ffd36b;border-radius:5px;padding:4px 14px;font-size:18px;line-height:24px;font-weight:700;color:${FOREST};">{{title}}</span></td>
<td width="44" align="right" style="width:44px;"><div style="width:40px;height:16px;background-color:#ffd36b;border-top:4px solid #c98f1e;border-radius:3px 3px 20px 20px;font-size:0;line-height:0;">&nbsp;</div></td></tr></table></div>`
const CATALOG = frame('#cfe8dc', '#edf7f1', `<tr><td bgcolor="${PINE}" style="background-color:${PINE};"><img src="${picture('catalog-top')}" width="600" alt="" style="display:block;width:100%;height:auto;border:0;"></td></tr>
<tr><td bgcolor="${PINE}" style="background-color:${PINE};padding:14px 32px 32px 32px;font-family:${ROUND};">
<p style="margin:0;font-size:{{#if long_name}}40px;line-height:44px{{else}}56px;line-height:58px{{/if}};overflow-wrap:anywhere;font-weight:800;letter-spacing:-0.02em;color:#ffffff;">{{newsletter}}</p>
<p style="margin:10px 0 0 0;font-size:16px;line-height:24px;color:#c4e6da;">No. {{number}}, {{date}}</p>
</td></tr>
{{#if has_opening}}<tr><td style="padding:30px 32px 0 32px;font-family:${ROUND};">${paras('opening', `margin:0 0 12px 0;font-size:18px;line-height:28px;color:${FOREST};`)}</td></tr>{{/if}}
{{#each sections}}{{#if many_sections}}<tr><td style="padding:24px 16px 0 16px;font-family:${ROUND};">${drawer}</td></tr>{{/if}}
{{#each items}}{{#if is_lead}}<tr><td style="padding:18px 16px 14px 16px;font-family:${ROUND};"><div style="background-color:#ffffff;border-radius:8px;padding:22px 16px 18px 16px;">
${headline(28, 34, FOREST)}
<p style="margin:0 0 14px 0;padding-bottom:12px;border-bottom:2px solid #ff7a5c;font-size:14px;line-height:20px;color:${MOSS};">{{source}}{{#if date}}{{#if source}}, {{/if}}{{date}}{{/if}}{{#if authors}}<br>{{authors}}{{/if}}</p>
${paras('summary', `margin:0 0 12px 0;font-size:16px;line-height:25px;color:${FOREST};`)}${lines(FOREST, FOREST)}${coverage(FOREST, '#0b6a55')}</div></td></tr>{{else}}<tr><td style="padding:0 32px;font-family:${ROUND};">${beside('border-bottom:1px solid #b5d6c8;padding:18px 0 10px 0;', [130, 24, 382], `<strong style="color:#0b6a55;">{{source}}</strong>{{#if date}}<br>{{date}}{{/if}}`, `${headline(18, 24, FOREST).replace('0 0 10px 0', '0 0 6px 0')}
${authors(MOSS)}${paras('summary', `margin:0 0 8px 0;font-size:15px;line-height:23px;color:${FOREST};`)}${lines(FOREST, FOREST)}${coverage(FOREST, '#0b6a55')}`, { aStyle: `min-width:130px;max-width:100%;width:calc((420px - 100%) * 999);padding-bottom:4px;font-size:14px;line-height:20px;color:${MOSS};` })}</td></tr>{{/if}}{{/each}}{{/each}}
{{#if has_closing}}<tr><td style="padding:26px 32px 0 32px;font-family:${ROUND};">${paras('closing', `margin:0 0 12px 0;font-size:16px;line-height:25px;color:${FOREST};`)}</td></tr>{{/if}}
<tr><td style="padding:18px 32px 28px 32px;font-family:${ROUND};"><p style="margin:0;font-size:13px;line-height:20px;color:${MOSS};">{{newsletter}}, No. {{number}}. From your reporter in the Workshop.</p></td></tr>
<tr><td bgcolor="${PINE}" style="background-color:${PINE};"><img src="${picture('catalog-end')}" width="600" alt="" style="display:block;width:100%;height:auto;border:0;"></td></tr>`)

// ---- Press: a newspaper coming off the press: the sheet runs from the rollers in the masthead picture to its cut edge
// at the end, 92% wide as in the pictures; the lead large, the second story on a yellow band, the rest in two columns
const SLAB = "Rockwell,'Roboto Slab','Bookman Old Style',Georgia,serif"
const INK = '#1d2147', STEEL = '#586087', SUN = '#ffc93c'
const news = (size, line) => headline(size, line, INK, `font-family:${SLAB};`)
const from = c => `<p style="margin:0 0 4px 0;font-size:14px;line-height:20px;color:${c};">{{source}}{{#if date}}{{#if source}}, {{/if}}{{date}}{{/if}}</p>`
const PRESS = frame('#ffe39a', SUN, `<tr><td><img src="${picture('press-top')}" width="600" alt="" style="display:block;width:100%;height:auto;border:0;"></td></tr>
<tr><td align="center"><table role="presentation" width="92%" cellpadding="0" cellspacing="0" border="0" style="width:92%;background-color:#ffffff;">
<tr><td style="padding:14px 24px 0 24px;font-family:${ROUND};">
<p style="margin:0;font-family:${SLAB};font-size:{{#if long_name}}40px;line-height:44px{{else}}58px;line-height:60px{{/if}};overflow-wrap:anywhere;font-weight:700;letter-spacing:-0.035em;color:${INK};">{{newsletter}}</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:14px;"><tr>
<td style="border-top:4px solid ${INK};border-bottom:1px solid ${INK};padding:8px 0;font-family:${ROUND};font-size:14px;line-height:20px;font-weight:600;color:${INK};">{{date}}</td>
<td align="right" style="border-top:4px solid ${INK};border-bottom:1px solid ${INK};padding:8px 0;font-family:${ROUND};font-size:14px;line-height:20px;font-weight:600;color:${INK};">No. {{number}}</td>
</tr></table></td></tr>
{{#if has_opening}}<tr><td style="padding:22px 24px 0 24px;font-family:${ROUND};">${paras('opening', `margin:0 0 10px 0;font-size:17px;line-height:27px;color:${INK};`)}</td></tr>{{/if}}
{{#each sections}}{{#if many_sections}}<tr><td style="padding:22px 24px 18px 24px;font-family:${SLAB};"><p style="margin:0;padding-top:10px;border-top:4px solid ${INK};font-size:22px;line-height:28px;font-weight:700;color:#c93a22;">{{title}}</p></td></tr>{{else}}<tr><td style="font-size:0;line-height:0;height:20px;">&nbsp;</td></tr>{{/if}}
<tr><td style="padding:0 12px;font-family:${ROUND};"><div style="font-size:0;">{{#each items}}{{#if is_lead}}<div style="padding:0 12px 26px 12px;">
${news(34, 40)}${from(STEEL)}${authors(STEEL)}<div style="padding-top:8px;">${paras('summary', `margin:0 0 12px 0;font-size:17px;line-height:26px;color:${INK};`)}</div>${lines(INK, INK)}${coverage(INK, '#1f55c4')}</div>{{else}}{{#if is_feature}}<div style="background-color:#ffe08a;margin:0 0 26px 0;padding:24px 12px 16px 12px;">
${news(26, 32)}${from(INK)}${authors(INK)}<div style="padding-top:6px;">${paras('summary', `margin:0 0 10px 0;font-size:16px;line-height:25px;color:${INK};`)}</div>${lines(INK, INK)}${coverage(INK, INK)}</div>{{else}}${half('0 12px 22px 12px', `${news(19, 25)}${from(STEEL)}${authors(STEEL)}<div style="padding-top:4px;">${paras('summary', `margin:0 0 8px 0;font-size:15px;line-height:23px;color:${INK};`)}</div>${lines(INK, INK)}${coverage(INK, '#1f55c4')}`, 'is_alone_small')}{{/if}}{{/if}}{{/each}}</div></td></tr>{{/each}}
<tr><td style="padding:0 24px 22px 24px;font-family:${ROUND};"><div style="border-top:1px solid ${INK};padding-top:16px;">${paras('closing', `margin:0 0 12px 0;font-size:16px;line-height:25px;color:${INK};`)}<p style="margin:0;font-size:13px;line-height:20px;color:${STEEL};">{{newsletter}}, No. {{number}}. From your reporter in the Workshop.</p></div></td></tr>
</table></td></tr>
<tr><td><img src="${picture('press-end')}" width="600" alt="" style="display:block;width:100%;height:auto;border:0;"></td></tr>`)

// in the order shown; line: what it is, for the people choosing; palette: the colours given to the sections in turn
// ({{color}}) and to the stories after the lead ({{tint}})
export const TEMPLATES = [
  { key: 'picked', name: 'Picked', line: 'Every story is a piece of fruit, with the source and date on its sticker. Pink, peach and lime.', palette: ['#4b1d52', '#14694a', '#7a4a22', '#4d6b12'], template: PICKED },
  { key: 'line', name: 'Line', line: 'A subway map: one line runs through the letter with a stop for each story, and each section has its own color.', palette: [RED, '#00845c', '#1f74d6', '#cf2e7d'], template: LINE },
  { key: 'lights', name: 'Lights On', line: 'An apartment building at dusk: every story is a lit window, from the roof down to the street.', palette: [LAMP], template: LIGHTS },
  { key: 'catalog', name: 'Catalog', line: 'A library card catalog, the easiest to scan: a drawer per section, then a list with the source beside each story.', palette: ['#17806f', '#ff7a5c', '#8fd0ff', '#ffb3c1'], template: CATALOG },
  { key: 'press', name: 'Press', line: 'A newspaper coming off the press: the lead large, the next story on a yellow band, the rest in two columns.', palette: [INK], template: PRESS },
]
