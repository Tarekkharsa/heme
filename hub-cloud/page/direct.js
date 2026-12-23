// Lets two devices of a circle talk without the hub in between when they can reach each other, which
// is mostly on the same network. The hub only introduces them. The frames are the circle's sealed
// ones, unchanged, so nothing is trusted more than before. There is no relay server: when the direct
// way fails, `send` says so and the frame goes through the hub.
//
//   const d = direct({ me, signal, onFrame, onState })
//   d.open(peer)          tries to reach a peer; safe to repeat
//   d.heard(peer, text)   what the peer's `signal` sent
//   d.send(peer, frame)   true when it went directly, false when the hub has to carry it
//   d.state(peer)         'hub' | 'opening' | 'open'
//   d.close(peer)         without a peer, all of them
//
// `me` and `peer` are device ids (text). `signal(peer, text)` must bring the text to that one peer
// sealed by the circle: the text holds the fingerprint of the connection's certificate, so whoever could
// change it could sit in the middle. `servers` may name STUN servers, which also finds a way between
// some different networks but tells those servers this device's address. None are used unless given.

const FRAME = 65536, WAITING = 1 << 20, SIGNAL = 16384

export function direct({ me, signal, onFrame, onState = () => {}, servers = [], patience = 10000 }) {
  const peers = new Map() // peer -> { pc, channel, id, state, timer }
  const asked = new Map() // peer -> when we last asked it to make the offer
  const state = peer => peers.get(peer)?.state ?? 'hub'
  const say = (peer, what) => signal(peer, JSON.stringify(what))
  const token = () => [...crypto.getRandomValues(new Uint8Array(8))].map(b => b.toString(16).padStart(2, '0')).join('')

  function drop(p, peer) {
    clearTimeout(p.timer); p.channel.onopen = p.channel.onclose = p.channel.onmessage = p.pc.onconnectionstatechange = null; p.pc.close()
    if (peers.get(peer) !== p) return
    const was = p.state; peers.delete(peer); asked.delete(peer)
    if (was !== 'hub') onState(peer, 'hub')
  }
  function turn(p, peer, to) { if (peers.get(peer) === p && p.state !== to) { p.state = to; onState(peer, to) } }

  // The channel is agreed on beforehand, so one text each way is all it takes.
  function start(peer, id) {
    const old = peers.get(peer)
    const pc = new RTCPeerConnection({ iceServers: servers }), channel = pc.createDataChannel('heme', { negotiated: true, id: 0 })
    const p = { pc, channel, id, state: 'opening', timer: 0 }
    peers.set(peer, p)
    if (old) drop(old, peer)
    if (old?.state !== 'opening') onState(peer, 'opening')
    p.timer = setTimeout(() => drop(p, peer), patience)
    channel.binaryType = 'arraybuffer'
    channel.onopen = () => { clearTimeout(p.timer); turn(p, peer, 'open') }
    channel.onclose = () => drop(p, peer)
    channel.onmessage = m => { if (m.data instanceof ArrayBuffer && m.data.byteLength <= FRAME) onFrame(peer, new Uint8Array(m.data)) }
    pc.onconnectionstatechange = () => {
      // Disconnected may heal by itself. Until then the hub carries the frames.
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') drop(p, peer)
      else if (channel.readyState === 'open') turn(p, peer, pc.connectionState === 'connected' ? 'open' : 'hub')
    }
    return p
  }
  // Waits until this device's own addresses are known. On one network that takes milliseconds.
  const ready = pc => new Promise(done => {
    if (pc.iceGatheringState === 'complete') return done()
    const t = setTimeout(done, 2000)
    pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') { clearTimeout(t); done() } })
  })
  async function describe(p, peer, kind) {
    await p.pc.setLocalDescription(); await ready(p.pc)
    if (peers.get(peer) === p) say(peer, { direct: kind, id: p.id, sdp: p.pc.localDescription.sdp })
  }
  async function attempt(p, peer, f) { try { await f() } catch { drop(p, peer) } }

  // The device with the lower id makes the offer, so that two who start at once don't collide.
  function offer(peer) { const p = start(peer, token()); attempt(p, peer, () => describe(p, peer, 'offer')) }
  function open(peer) {
    if (peer === me || peers.has(peer)) return
    if (me < peer) return offer(peer)
    if (Date.now() - (asked.get(peer) ?? 0) < patience) return
    asked.set(peer, Date.now()); say(peer, { direct: 'want' })
  }
  function heard(peer, text) {
    let m; try { if (text.length > SIGNAL) return; m = JSON.parse(text) } catch { return }
    if (peer === me || !m) return
    // One data channel and nothing else: no sound, no picture.
    const fine = typeof m.id === 'string' && m.id.length <= 32 && typeof m.sdp === 'string' && /^m=application /m.test(m.sdp) && !/^m=(?!application )/m.test(m.sdp)
    const p = peers.get(peer)
    if (m.direct === 'want') { if (me < peer && p?.state !== 'opening') offer(peer) }
    else if (m.direct === 'offer' && fine && peer < me) {
      const q = start(peer, m.id)
      attempt(q, peer, async () => { await q.pc.setRemoteDescription({ type: 'offer', sdp: m.sdp }); await describe(q, peer, 'answer') })
    }
    else if (m.direct === 'answer' && fine && p?.id === m.id && p.pc.signalingState === 'have-local-offer') attempt(p, peer, () => p.pc.setRemoteDescription({ type: 'answer', sdp: m.sdp }))
  }
  function send(peer, frame) {
    const p = peers.get(peer)
    if (p?.state !== 'open' || frame.byteLength > Math.min(FRAME, p.pc.sctp?.maxMessageSize || FRAME) || p.channel.bufferedAmount + frame.byteLength > WAITING) return false
    try { p.channel.send(frame); return true } catch { return false }
  }
  function close(peer) { for (const [name, p] of [...peers]) if (peer === undefined || name === peer) drop(p, name) }
  return { open, heard, send, state, close }
}
