// A made-up edition to draw a design on where there is no real one: in a Designer project, and in Reporter before the
// first edition when a design is changed. Its stories, outlets and people are invented; the links go to example.org.
const item = (headline, summary, extra = {}) => ({ story: 0, headline, summary, lines: [], coverage: [], kind: 'Study', title: headline, source: 'Example Journal', date: '2026-01-03', authors: '', link: 'https://example.org/', ...extra })

export const SAMPLE_EDITION = { n: 1, date: '2026-01-05', subject: 'A sample edition', content: {
  opening: 'Three studies and two pieces of news this week. This is a sample edition with made-up stories, to show how the design holds a real one.',
  closing: '',
  sections: [
    { title: 'Studies', items: [
      item('Night shifts cost dock workers an hour of sleep', 'Researchers followed forty workers for six weeks. Those on night shifts slept about an hour less than those on days.\n\nThe gap was largest in the first week of a new rota.',
        { lines: [{ label: 'Evidence', text: 'One group of forty workers, followed for six weeks; no comparison group.' }], authors: 'A. Writer and B. Writer', link: 'https://example.org/a',
          coverage: [{ story: 0, title: 'Why the night crew sleeps less', source: 'Example Daily', date: '2026-01-04', link: 'https://example.org/b' }] }),
      item('Harbour noise had no measurable effect on blood pressure', 'A year of readings from two hundred residents found no difference between streets near the quays and streets further away.', { authors: 'C. Author', link: 'https://example.org/c' }),
      item('Short breaks every two hours cut lifting injuries', 'A trial at three warehouses compared fixed breaks with breaks taken when asked for.', { source: 'Example Review', link: 'https://example.org/d' }),
    ] },
    { title: 'News', items: [
      item('The fish market opens a night hall', 'Late boats can now sell their catch after ten in the evening.', { kind: 'News', source: 'Example News', date: '2026-01-04', link: 'https://example.org/e' }),
      item('A new ferry timetable from March', 'The first boat leaves half an hour earlier on weekdays.', { kind: 'News', source: 'Example News', date: '2026-01-02', link: 'https://example.org/f' }),
    ] },
  ] } }
