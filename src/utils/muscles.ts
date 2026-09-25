// Many watches record strength sets as UNKNOWN exercises, so Garmin often
// doesn't know which muscles a session worked. The note the user writes on the
// session ("Press banca, remo y plancha") is then the only source: this reads
// the muscle groups named there, and nothing else.

// Matched as word starts on the lowercased, accent-free note. One group per
// word: an exercise only maps to the muscle it is named after or mainly works.
const GROUPS: [string, RegExp][] = [
  ['Pecho', /\b(pecho|pectoral|press (de )?banca|aperturas)/],
  ['Espalda', /\b(espalda|dorsal|remo|jalon|dominadas)/],
  ['Hombros', /\b(hombro|deltoide|press militar|elevaciones laterales)/],
  ['Bíceps', /\bbiceps/],
  ['Tríceps', /\btriceps/],
  ['Core', /\b(core|abs\b|abdominal|crunch|plancha|oblicuo)/],
  ['Lumbares', /\blumbar/],
  ['Cuádriceps', /\b(cuadriceps|sentadilla|zancada|prensa)/],
  ['Isquios', /\b(isquio|femoral|peso muerto)/],
  ['Glúteos', /\b(gluteo|hip thrust)/],
  ['Aductores', /\b(aduccion|aductor)/],
  ['Abductores', /\b(abduccion|abductor)/],
  ['Gemelos', /\b(gemelo|soleo|pantorrilla)/],
  ['Piernas', /\bpierna/],
]

/** Muscle groups named in a session note, in the order they were written. */
export function musclesFromNotes(notes: string | null | undefined): string[] {
  if (!notes) return []
  const text = notes.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  return GROUPS
    .map(([name, re]) => ({ name, at: text.search(re) }))
    .filter(m => m.at >= 0)
    .sort((a, b) => a.at - b.at)
    .map(m => m.name)
}
