import assert from 'node:assert/strict'
import { test } from 'bun:test'
import { Notices } from '../src/lib/notices.svelte.ts'

const alertKeys = (notices: Notices) => notices.alerts.map(({ key }) => key)

test('an alert stays until the same task reports again', () => {
  const notices = new Notices()
  const report = notices.reporter('amp')
  report('write:1', 'error', 'Could not write CH 1.')
  report('write:2', 'success', 'Saved CH 2.')
  assert.deepEqual(alertKeys(notices), ['write:1'])
  notices.reporter('live-sets')('write:1', 'status', 'Writing CH 1…')
  assert.deepEqual(alertKeys(notices), [])
})

test('a repeated failure replaces its alert instead of stacking', () => {
  const notices = new Notices()
  const report = notices.reporter('amp')
  report('patch', 'error', 'First')
  report('patch', 'error', 'Second')
  assert.deepEqual(notices.alerts, [{ key: 'patch', kind: 'error', message: 'Second' }])
})

test('a result ends progress in its own area only', () => {
  const notices = new Notices()
  notices.reporter('backup')('backup', 'status', 'Reading…')
  notices.reporter('live-sets')('save', 'success', 'Created set.')
  assert.equal(notices.statusIn('backup'), 'Reading…')
  notices.reporter('backup')('backup', 'success', 'Downloaded.')
  assert.equal(notices.status, undefined)
})

test('only the latest toasts are kept', () => {
  const notices = new Notices()
  const report = notices.reporter('amp')
  for (const message of ['1', '2', '3', '4']) report('save', 'success', message)
  assert.deepEqual(
    notices.toasts.map(({ message }) => message),
    ['2', '3', '4'],
  )
})
