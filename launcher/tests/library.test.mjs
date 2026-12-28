import assert from 'node:assert/strict'
import test from 'node:test'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import { launcherScript, modules } from './launcher-source.mjs'

const library = modules.find(file => file.fileName === 'library.ts')
const names = ['activeCopy', 'levelFor', 'needsPrewarmBeforePlay', 'stateLabel']
const parts = library.statements.filter(node =>
  (ts.isFunctionDeclaration(node) && names.includes(node.name?.text)) ||
  (ts.isVariableStatement(node) && node.declarationList.declarations[0].name.getText() === 'key'))
assert.equal(parts.length, names.length + 1)
const script = launcherScript(parts.map(node => node.getText().replace(/^export /, '')).join('\n'))

function fixture(path, gameDir) {
  const copy = {
    path, ready: true, prewarmState: 'partial', prewarmLevel: 'essential',
  }
  const state = {
    tx: text => text,
    config: {
      prewarmAuto: true,
      prewarmLevel: 'essential',
      paths: { gameDir },
      library: [copy],
    },
    copy,
  }
  runInNewContext(script, state)
  return state
}

test('auto prewarm follows the saved state and level, including partial runs', () => {
  const s = fixture('/games/title', '/games/title')
  assert.equal(s.needsPrewarmBeforePlay(), true, 'partial prewarm needs another attempt')
  s.copy.prewarmState = 'ready'
  assert.equal(s.needsPrewarmBeforePlay(), false)
  assert.equal(s.stateLabel(s.copy), 'Prewarm ready')

  s.config.prewarmLevel = 'complete'
  assert.equal(s.needsPrewarmBeforePlay(), true, 'a ready copy at another level needs prewarm')
  assert.equal(s.stateLabel(s.copy), 'Prewarm needed')
  s.copy.prewarmLevel = 'complete'
  assert.equal(s.needsPrewarmBeforePlay(), false)
  assert.equal(s.stateLabel(s.copy), 'Prewarm ready')

  s.config.prewarmAuto = false
  s.config.prewarmLevel = 'essential'
  assert.equal(s.needsPrewarmBeforePlay(), false)
})

const renderNames = ['busyLocked', 'levelFor', 'prewarmDetail', 'renderCopy', 'renderLibrary', 'renderPrewarmPanel', 'stateLabel']
const renderParts = library.statements.filter(node =>
  (ts.isFunctionDeclaration(node) && renderNames.includes(node.name?.text)) ||
  (ts.isVariableStatement(node) && node.declarationList.declarations[0].name.getText() === 'key'))
assert.equal(renderParts.length, renderNames.length + 1)
const renderScript = launcherScript(renderParts.map(node => node.getText().replace(/^export /, '')).join('\n'))

function renderPage(config) {
  const escape = text => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  const context = {
    config, busy: false, activeRun: undefined, queue: [], queueRunning: false, queueDone: 0,
    isBusyProcess: () => false,
    esc: escape,
    tx: (text, ...args) => escape(text.replace(/\{(\d+)\}/g, (_, i) => args[i])),
  }
  runInNewContext(renderScript, context)
  return context
}

test('the Library page renders the empty state and real game cards', () => {
  const empty = renderPage({ paths: { gameDir: '' }, library: [], libraryRoots: [], prewarmLevel: 'essential', prewarmAuto: true, prewarmWorkers: 'auto' })
  const emptyHtml = empty.renderLibrary()
  assert.match(emptyHtml, /class="library-page"/)
  assert.match(emptyHtml, /No games yet/)
  assert.match(emptyHtml, /data-lib-action="add"/)

  const path = 'C:\\Games\\Title'
  const copy = {
    path, title: 'Custom <Game>', titleId: '00AB4321', executable: path + '\\Game.exe',
    ready: true, prewarmState: 'partial', prewarmLevel: 'essential', prewarmPrepared: 3, prewarmTotal: 5, prewarmAt: 123,
  }
  const filled = renderPage({ paths: { gameDir: path }, library: [copy], libraryRoots: [], prewarmLevel: 'essential', prewarmAuto: true, prewarmWorkers: 'auto' })
  const html = filled.renderLibrary()
  assert.match(html, /Custom &lt;Game&gt;/)
  assert.match(html, /lib-tag active/)
  assert.match(html, /Prewarm partial/)
  assert.match(html, /Game\.exe/)
  assert.match(html, /data-lib-action="prewarm"/)
  assert.match(html, /data-lib-action="rename"/)
  assert.match(html, /data-lib-action="remove"/)
  assert.doesNotMatch(html, /data-lib-action="select"/)
  assert.match(html, /Essential · 3 \/ 5/)
})

test('the library page attaches its click handler only once', () => {
  const wire = library.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'wireLibrary')
  assert.ok(wire)
  let listeners = 0
  const page = { dataset: {}, addEventListener: () => { listeners += 1 } }
  const context = { document: { querySelector: () => page }, el: () => null }
  runInNewContext(launcherScript(wire.getText()), context)
  context.wireLibrary()
  context.wireLibrary()
  assert.equal(listeners, 1)
})

test('path matching keeps case on Linux and folds it on Windows', () => {
  const s = fixture('/Games/Title', '/games/title')
  assert.equal(s.needsPrewarmBeforePlay(), true, 'Windows paths compare without case')
  s.copy.path = '/games/other'
  s.config.library[0] = s.copy
  assert.equal(s.needsPrewarmBeforePlay(), false, 'another path is not the active copy')
  s.copy.path = '/Games/Title'
  s.config.linux = { pins: {} }
  assert.equal(s.needsPrewarmBeforePlay(), false, 'Linux paths compare with case')
})
