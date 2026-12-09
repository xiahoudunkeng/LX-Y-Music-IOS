import { AppState } from 'react-native'
import { Navigation } from 'react-native-navigation'
import { COMPONENT_IDS } from '@/config/constant'
import { navigations, popTo } from '@/navigation'
import commonState from '@/store/common/state'
import playerState from '@/store/player/state'

let pending = false
const navigationState = { routing: false }
let scheduled = false
let initialized = false

// Coalesce Linking + the native pending URL, and wait for the home component on
// cold launches. Returning to the app must never start playback by itself.
const flush = async() => {
  if (!pending || navigationState.routing || AppState.currentState != 'active') return
  const ids = commonState.componentIds
  if (!ids.some(({ name }) => name == COMPONENT_IDS.home)) return
  pending = false
  if (!playerState.playMusicInfo.musicInfo) return
  const detail = ids.find(({ name }) => name == COMPONENT_IDS.playDetail)
  const top = ids[ids.length - 1]
  if (detail?.id == top?.id) return
  navigationState.routing = true
  try {
    if (detail) await popTo(detail.id)
    else if (top) navigations.pushPlayDetailScreen(top.id)
  } catch (error) {
    console.warn('[Playback activity] Open player failed:', error)
  } finally {
    navigationState.routing = false
    if (pending) schedule()
  }
}

const schedule = () => {
  if (scheduled) return
  scheduled = true
  requestAnimationFrame(() => {
    scheduled = false
    void flush()
  })
}

export const requestOpenPlayer = () => {
  if (!initialized) {
    initialized = true
    global.state_event.on('componentIdsUpdated', schedule)
    AppState.addEventListener('change', (state) => {
      if (state == 'active') schedule()
    })
    Navigation.events().registerComponentDidAppearListener(schedule)
  }
  pending = true
  schedule()
}
