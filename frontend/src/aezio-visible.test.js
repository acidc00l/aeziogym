// AezioGym: ejercicios visibles, nombres de Aezio y búsqueda sin tildes.
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { setAezioBuild } from './lib/build-caps.js'
import { allExercises, EXIDX, visibleCatalogue, setVisibleExercises, searchExercises, bodyParts } from './lib/exercises.js'
import { _setAezioNames, _setLangState, exerciseNameFor, exerciseNameClass, descFor, exerciseNameSearchText } from './lib/i18n-core.js'
import NAMES from './aezio/names-es.json'

describe('AezioGym: visibles', () => {
  beforeAll(() => setAezioBuild(true))
  afterAll(() => { setVisibleExercises(null); setAezioBuild(false); _setAezioNames(null); _setLangState('en', {}, null, null) })

  it('sin lista se ve el catálogo entero', () => {
    setVisibleExercises(null)
    expect(allExercises({}).length).toBeGreaterThan(5000)
  })
  it('con lista solo salen los visibles y los propios; el resto sigue en EXIDX', () => {
    setVisibleExercises(['0025', '0197'])
    const own = { id: 'mi-1', n: 'mi ejercicio', custom: true }
    const all = allExercises({ customEx: [own] })
    expect(all.map(e => e.id)).toEqual(['mi-1', '0025', '0197'])
    expect(visibleCatalogue()).toHaveLength(2)
    expect(EXIDX['0001']).toBeTruthy()
    expect(bodyParts().length).toBeGreaterThan(0)
  })
  it('una lista que no casa con nada se ignora', () => {
    setVisibleExercises(['xx'])
    expect(allExercises({}).length).toBeGreaterThan(5000)
  })
  it('sin modo AezioGym no filtra', () => {
    setVisibleExercises(['0025'])
    setAezioBuild(false)
    expect(allExercises({}).length).toBeGreaterThan(5000)
    setAezioBuild(true)
  })
})

describe('AezioGym: nombres y búsqueda', () => {
  beforeAll(() => { setAezioBuild(true); setVisibleExercises(null); _setAezioNames(NAMES); _setLangState('es', {}, null, { 3533: 'otra cosa' }, true, false) })
  afterAll(() => { setAezioBuild(false); _setAezioNames(null); _setLangState('en', {}, null, null) })

  it('usa el nombre de Aezio, sin el original entre paréntesis ni mayúsculas forzadas', () => {
    expect(exerciseNameFor(EXIDX['0025'])).toBe('Press de banca con barra')
    expect(exerciseNameClass(EXIDX['0025'])).toBe('')
    expect(exerciseNameSearchText(EXIDX['0025'])).toContain('barbell bench press')
  })
  // fase681: dados de alta en Aezio después de generar names-es.json; el 2368 cambió de nombre en la fase675
  it.each([
    ['2165', 'Paso lateral con banda'], ['4347', 'Curl femoral de pie en máquina'], ['1547', 'Curl femoral de pie en polea'],
    ['6234', 'Curl de bíceps en anillas'], ['4058', 'Dragon flag con elevación de piernas'], ['4982', 'Dragon flag negativo'],
    ['9320', 'Suspensión isométrica en barra (supina)'], ['2368', 'Sentadilla dividida (split)'],
    // fase687: pack de 12 de Gym visual
    ['3650', 'Salto al cajón'], ['4844', 'Salto en profundidad (depth jump)'],
    ['0564', 'Salto lateral al cajón'], ['5166', 'Salto al cajón a una pierna'],
    ['3442', 'Lanzamiento de balón medicinal por encima de la cabeza'], ['0463', 'Plancha frontal'],
    ['1161', 'Remo en máquina de cardio (ergómetro)'], ['7746', 'Curl nórdico'],
    ['1600', 'Salto de longitud a pies juntos'], ['3551', 'Desplazamiento lateral ida y vuelta'],
  ])('el %s se llama como en Aezio', (id, name) => {
    expect(EXIDX[id]).toBeTruthy()
    expect(exerciseNameFor(EXIDX[id])).toBe(name)
  })
  it('un ejercicio propio conserva su nombre', () => {
    expect(exerciseNameFor({ id: '0025', n: 'mío', custom: true })).toBe('mío')
  })
  it('oculta la descripción en inglés si tiene nombre de Aezio', () => {
    expect(descFor(EXIDX['0025'])).toBe('')
  })
  it('busca sin tildes ni mayúsculas', () => {
    const all = allExercises({})
    const ids = q => searchExercises(all, q).map(e => e.id)
    expect(ids('jalon')).toContain('0197')
    expect(ids('JALÓN al pecho')).toContain('0197')
    expect(ids('bulgara')).toContain('3533')
    expect(ids('búlgara')).toContain('3533')
    expect(ids('press banca')).toContain('0025')
  })
})
