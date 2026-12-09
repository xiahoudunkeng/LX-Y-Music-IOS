import { NativeModules, Platform } from 'react-native'

interface NativePlaybackIntegration {
  beginPlaybackActivityTransition?: () => Promise<void>
  endPlaybackActivityTransition?: (completed: boolean) => Promise<void>
  setPlaybackLiveActivityEnabled?: (enabled: boolean) => Promise<void>
  getPlaybackIntegrationStatus?: () => Promise<Record<string, unknown>>
  consumePlaybackActivityURL?: () => Promise<string | null>
}

const native = NativeModules.NowPlayingModule as NativePlaybackIntegration | undefined

export const setPlaybackLiveActivityEnabled = async(enabled: boolean): Promise<void> => {
  if (Platform.OS != 'ios') return
  await native?.setPlaybackLiveActivityEnabled?.(enabled)
}

export const getPlaybackIntegrationStatus = async(): Promise<Record<string, unknown>> => {
  if (Platform.OS != 'ios') return { supported: false }
  return await native?.getPlaybackIntegrationStatus?.() ?? { supported: false }
}

export const consumePlaybackActivityURL = async(): Promise<string | null> => {
  if (Platform.OS != 'ios') return null
  return await native?.consumePlaybackActivityURL?.() ?? null
}

// A FLAC / TrackPlayer switch resets the engine's Now Playing metadata. Keep
// this optional display alive across that internal reset without owning audio.
export const withPlaybackActivityTransition = async<T>(action: () => Promise<T>): Promise<T> => {
  if (Platform.OS != 'ios' || !native?.beginPlaybackActivityTransition || !native.endPlaybackActivityTransition) return action()
  const started = await native.beginPlaybackActivityTransition().then(() => true, () => false)
  let completed = false
  try {
    const result = await action()
    completed = true
    return result
  } finally {
    if (started) await native.endPlaybackActivityTransition(completed).catch(() => {})
  }
}
