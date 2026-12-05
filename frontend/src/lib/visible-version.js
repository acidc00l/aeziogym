import { useSyncExternalStore } from 'react'
import { subscribeVisible, getVisibleVersion } from './exercises.js'

/** Cambia cuando llega otra lista de ejercicios visibles o cambia el modo AezioGym; para que las listas se repinten.
 *  Aparte de exercises.js a propósito: ese archivo lo cargan también la API y el MCP en node puro, sin react. */
export const useVisibleVersion = () => useSyncExternalStore(subscribeVisible, getVisibleVersion)
