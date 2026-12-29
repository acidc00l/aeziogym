// Aezio (fase672): el aviso de cómo se marca una serie. Sale solo en el primer entreno de un perfil
// y hasta que marca la primera serie (con el círculo o eligiendo el RIR) o lo cierra. No tiene
// temporizador: quien tarda diez minutos en su primera serie lo sigue teniendo delante.

/** Un entreno en directo de un perfil que aún no ha terminado ninguno. */
export const firstWorkout = S => !!S?.active && !S.active.editingWorkoutId && !S.active.backfill && !(S.workouts || []).length

const started = x => !!x.done || !!x.sides?.L?.done || !!x.sides?.R?.done

export const tickHintOn = S => firstWorkout(S) && !S.hints?.tickSets
  && !(S.active.entries || []).some(e => (e.sets || []).some(started))
