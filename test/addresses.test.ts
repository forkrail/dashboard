// npm test
//
// Which addresses are on the public internet (src/lib/addresses.ts): what an app names for its
// details is only read from one, however the address is written.

import assert from 'node:assert/strict'
import { test } from 'node:test'

const { networkOf, privateV6, publicAddress } = await import('../src/lib/addresses.ts')

test('a private, local or reserved address is never public, in any spelling', () => {
  for (const no of [
    ...['127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '192.0.2.1', '198.18.0.1', '224.0.0.1', '255.255.255.255'],
    ...['::1', '::', 'fd00::1', 'fe80::1', 'fe80::1%eth0', 'ff02::1', '2001:db8::1', 'fd00:ec2::254'],
    // An IPv4 address inside an IPv6 one: mapped (dotted and in hex), compatible, NAT64, 6to4, Teredo.
    ...['::ffff:127.0.0.1', '::ffff:7f00:1', '::ffff:a9fe:a9fe', '::7f00:1', '64:ff9b::a9fe:a9fe', '64:ff9b::808:808', '2002:7f00:1::', '2002:a9fe:a9fe::1', '2001:0:4136:e378::1'],
    ...['localhost', '', '1.2.3', '1.2.3.4.5', '256.1.1.1', '1::2::3', 'g::1', '1:2:3'],
  ])
    assert.equal(publicAddress(no), false, no)
})

test('a public host is public', () => {
  for (const yes of ['160.79.104.10', '8.8.8.8', '172.32.0.1', '2606:4700::1111', '2a00:1450:4009::200e', '2001:4860:4860::8888']) assert.equal(publicAddress(yes), true, yes)
  assert.equal(privateV6('::ffff:8.8.8.8'), false, 'a webhook may still name a public host this way')
})

test('requests are counted by IPv4 address, and by network for IPv6', () => {
  assert.equal(networkOf('203.0.113.9'), '203.0.113.9')
  assert.equal(networkOf('::ffff:203.0.113.9'), '203.0.113.9')
  assert.equal(networkOf('2606:4700:1:2:aaaa::1'), networkOf('2606:4700:1:2:ffff:1:2:3'))
  assert.notEqual(networkOf('2606:4700:1:2::1'), networkOf('2606:4700:1:3::1'))
})
