/* Run with: node --test scripts/check-playback-routing.js */
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { EventEmitter } = require('node:events')
const { test } = require('node:test')
const ts = require('typescript')

const root = path.resolve(__dirname, '..')
function load(source, mocks, extras = {}) {
  const result = { exports: {} }
  const compiled = ts.transpileModule(fs.readFileSync(path.join(root, source), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  })
  vm.runInNewContext(compiled.outputText, {
    module: result,
    exports: result.exports,
    require(name) {
      assert.ok(name in mocks, 'Unexpected import ' + name)
      return mocks[name]
    },
    console,
    ...extras,
  }, { filename: source })
  return result.exports
}

function harness({ active = true, song = true, ids = [] } = {}) {
  const events = new EventEmitter()
  const appEvents = new EventEmitter()
  const frames = []
  const pushes = []
  const pops = []
  let appeared
  const common = { componentIds: ids }
  const player = { playMusicInfo: { musicInfo: song ? { id: 'song' } : null } }
  const appState = {
    currentState: active ? 'active' : 'background',
    addEventListener(name, handler) { appEvents.on(name, handler) },
  }
  const api = load('src/core/init/deeplink/openPlayer.ts', {
    'react-native': { AppState: appState },
    'react-native-navigation': { Navigation: { events: () => ({ registerComponentDidAppearListener(handler) { appeared = handler } }) } },
    '@/config/constant': { COMPONENT_IDS: { home: 'home', playDetail: 'playDetail' } },
    '@/navigation': {
      navigations: { pushPlayDetailScreen(id) { pushes.push(id) } },
      async popTo(id) { pops.push(id) },
    },
    '@/store/common/state': { default: common },
    '@/store/player/state': { default: player },
  }, { global: { state_event: events }, requestAnimationFrame: (callback) => frames.push(callback) })
  return {
    ...api,
    common,
    pushes,
    pops,
    async frame() {
      for (const callback of frames.splice(0)) callback()
      await Promise.resolve()
      await Promise.resolve()
    },
    registerHome() {
      common.componentIds = [{ name: 'home', id: 'home-1' }]
      events.emit('componentIdsUpdated', common.componentIds)
    },
    foreground() {
      appState.currentState = 'active'
      appEvents.emit('change', 'active')
    },
    appeared() { appeared() },
  }
}

test('cold launch waits for Home registration and then opens current playback', async() => {
  const h = harness()
  h.requestOpenPlayer()
  await h.frame()
  assert.equal(h.pushes.length, 0)
  h.registerHome()
  await h.frame()
  assert.deepEqual(h.pushes, ['home-1'])
})

test('background launch waits until active', async() => {
  const h = harness({ active: false, ids: [{ name: 'home', id: 'home-1' }] })
  h.requestOpenPlayer()
  await h.frame()
  assert.equal(h.pushes.length, 0)
  h.foreground()
  await h.frame()
  assert.equal(h.pushes.length, 1)
})

test('pending URL and Linking event coalesce into one navigation', async() => {
  const h = harness({ ids: [{ name: 'home', id: 'home-1' }] })
  h.requestOpenPlayer()
  h.requestOpenPlayer()
  await h.frame()
  assert.equal(h.pushes.length, 1)
  h.common.componentIds.push({ name: 'playDetail', id: 'player-1' })
  h.requestOpenPlayer()
  h.appeared()
  await h.frame()
  assert.equal(h.pushes.length, 1)
  assert.equal(h.pops.length, 0)
})

test('existing playback screen is revealed instead of pushed twice', async() => {
  const h = harness({ ids: [{ name: 'home', id: 'home-1' }, { name: 'playDetail', id: 'player-1' }, { name: 'comment', id: 'comment-1' }] })
  h.requestOpenPlayer()
  await h.frame()
  assert.deepEqual(h.pops, ['player-1'])
  assert.equal(h.pushes.length, 0)
})

test('no loaded song leaves the app on Home without starting audio', async() => {
  const h = harness({ song: false, ids: [{ name: 'home', id: 'home-1' }] })
  h.requestOpenPlayer()
  await h.frame()
  assert.equal(h.pushes.length, 0)
  assert.equal(h.pops.length, 0)
})

test('optional native bridge is safe on older builds and Android', async() => {
  const oldBuild = load('src/utils/nativeModules/playbackActivity.ts', {
    'react-native': { Platform: { OS: 'ios' }, NativeModules: {} },
  })
  await oldBuild.setPlaybackLiveActivityEnabled(true)
  assert.equal(await oldBuild.consumePlaybackActivityURL(), null)
  assert.equal((await oldBuild.getPlaybackIntegrationStatus()).supported, false)
  const android = load('src/utils/nativeModules/playbackActivity.ts', {
    'react-native': {
      Platform: { OS: 'android' },
      NativeModules: {
        NowPlayingModule: {
          setPlaybackLiveActivityEnabled() { throw Error('must not call iOS bridge') },
        },
      },
    },
  })
  await android.setPlaybackLiveActivityEnabled(true)
})


test('stop after pause still publishes stop to Now Playing and Live Activity', () => {
  const appEvents = new EventEmitter()
  const published = []
  const api = load('src/core/init/player/playStatus.ts', {
    '@/plugins/player': { updateMetaData: async() => {} },
    '@/store/player/state': { default: { playMusicInfo: { musicInfo: null } } },
    '@/core/player/nowPlaying': { syncNowPlayingState: async(state) => { published.push(state) } },
  }, { global: { app_event: appEvents } })
  api.default()
  appEvents.emit('play')
  appEvents.emit('pause')
  appEvents.emit('stop')
  assert.deepEqual(published, ['play', 'pause', 'stop'])
})


test('engine transition is balanced on both success and failure', async() => {
  const calls = []
  const api = load('src/utils/nativeModules/playbackActivity.ts', {
    'react-native': {
      Platform: { OS: 'ios' },
      NativeModules: {
        NowPlayingModule: {
          async beginPlaybackActivityTransition() { calls.push('begin') },
          async endPlaybackActivityTransition(completed) { calls.push(completed) },
        },
      },
    },
  })
  assert.equal(await api.withPlaybackActivityTransition(async() => 'loaded'), 'loaded')
  await assert.rejects(api.withPlaybackActivityTransition(async() => { throw Error('source failed') }), /source failed/)
  assert.deepEqual(calls, ['begin', true, 'begin', false])
})
