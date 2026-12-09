import { memo, useState } from 'react'
import { Platform, View } from 'react-native'
import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import { useSettingValue } from '@/store/setting/hook'
import { createStyle, tipDialog } from '@/utils/tools'
import { getPlaybackIntegrationStatus, setPlaybackLiveActivityEnabled } from '@/utils/nativeModules/playbackActivity'
import CheckBoxItem from '../../components/CheckBoxItem'
import Button from '../../components/Button'

export default memo(() => {
  const t = useI18n()
  const enabled = useSettingValue('player.liveActivityEnabled')
  const [busy, setBusy] = useState(false)
  if (Platform.OS != 'ios') return null

  const changeEnabled = async(value: boolean) => {
    if (busy) return
    setBusy(true)
    try {
      const status = await getPlaybackIntegrationStatus()
      const activity = status.liveActivity as { supported?: boolean, systemAllowsActivities?: boolean } | undefined
      if (value && (!activity?.supported || !activity.systemAllowsActivities || !status.playbackExtensionPresent)) {
        await tipDialog({ title: t('setting_player_live_activity'), message: t('setting_player_live_activity_unavailable') })
        return
      }
      await setPlaybackLiveActivityEnabled(value)
      updateSetting({ 'player.liveActivityEnabled': value })
    } catch (error) {
      await tipDialog({ message: String(error) })
    } finally {
      setBusy(false)
    }
  }

  const showDiagnostics = async() => {
    try {
      const status = await getPlaybackIntegrationStatus()
      await tipDialog({ title: t('setting_player_integration_diagnostics'), message: JSON.stringify(status, null, 2) })
    } catch (error) {
      await tipDialog({ message: String(error) })
    }
  }

  return (
    <View style={styles.content}>
      <CheckBoxItem
        check={enabled}
        disabled={busy}
        onChange={changeEnabled}
        label={t('setting_player_live_activity')}
        helpDesc={t('setting_player_live_activity_tip')}
      />
      <View style={styles.button}>
        <Button onPress={showDiagnostics}>{t('setting_player_integration_diagnostics')}</Button>
      </View>
    </View>
  )
})

const styles = createStyle({
  content: { marginTop: 5 },
  button: { flexDirection: 'row', marginLeft: 25, marginTop: 8 },
})
