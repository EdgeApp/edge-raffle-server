import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { afterEach, beforeEach, describe, it } from 'node:test'

import * as raffle from '../server/raffle/raffleDatabase'
import * as rewards from '../server/rewards/rewardsDatabase'
import { isSafeCouchId } from '../server/shared/couchId'

// Everything here either escapes the database or names a CouchDB endpoint:
const badIds = [
  '_local/../../_all_dbs',
  'x_local/../../_users/_all_docs',
  '_design/../../_all_dbs',
  '_all_docs',
  '..',
  ''
]

/**
 * Replaces nano's HTTP client, so nothing here can reach a real database.
 * Records the paths nano would have asked for, and answers 404 to them all.
 */
function interceptNano(): { requests: string[]; restore: () => void } {
  // Nano may have its own copy of axios:
  const axios: any = createRequire(require.resolve('nano'))('axios')
  const requests: string[] = []
  const { create } = axios
  axios.create = () => async (req: { method?: string; url: string }) => {
    const { pathname } = new URL(req.url)
    requests.push(`${(req.method ?? 'GET').toUpperCase()} ${pathname}`)
    return {
      status: 404,
      statusText: 'Object Not Found',
      headers: {},
      data: { error: 'not_found', reason: 'missing' }
    }
  }
  return {
    requests,
    restore() {
      axios.create = create
    }
  }
}

describe('untrusted CouchDB ids', () => {
  let nano: ReturnType<typeof interceptNano>
  beforeEach(() => {
    nano = interceptNano()
  })
  afterEach(() => {
    nano.restore()
  })

  it('recognizes unsafe ids', () => {
    for (const id of badIds) assert.equal(isSafeCouchId(id), false, id)
    assert.equal(isSafeCouchId('summer-raffle:2026'), true)
  })

  it('still looks up ordinary ids', async () => {
    assert.equal(await raffle.getCampaignById('summer'), null)
    assert.equal(await rewards.getCampaignById('btc'), null)
    assert.equal(await rewards.getVerificationById('btc:1:ab'), null)
    assert.equal(await rewards.consumeCaptchaSession('0a1b'), false)
    assert.deepEqual(nano.requests, [
      'GET /raffle_campaigns/summer',
      'GET /rewards_campaigns/btc',
      'GET /rewards_verifications/btc%3A1%3Aab',
      'GET /rewards_captcha_sessions/0a1b'
    ])
  })

  it('never sends unsafe ids to CouchDB', async () => {
    for (const id of badIds) {
      assert.equal(await raffle.getCampaignById(id), null, id)
      assert.equal(await rewards.getCampaignById(id), null, id)
      assert.equal(await rewards.getVerificationById(id), null, id)
      assert.equal(await rewards.consumeCaptchaSession(id), false, id)
    }
    assert.deepEqual(nano.requests, [])
  })
})
