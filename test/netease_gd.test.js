import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { request } from '../src/providers/netease/util.js'

vi.mock('../src/providers/netease/util.js', async () => ({
    ...await vi.importActual('../src/providers/netease/util.js'),
    request: vi.fn(),
}))

let app
const audio_url = 'https://audio.example.com/full.mp3'
const endpoint = (id = '18520488', type = 'url', server = 'netease_gd') =>
    `https://music.example.com/api?server=${server}&type=${type}&id=${id}`

beforeEach(async () => {
    vi.resetModules()
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-07T12:00:00Z'))
    vi.stubEnv('RUNTIME', 'node')
    vi.stubGlobal('fetch', vi.fn())
    request.mockReset()
    app = new Hono()
    app.use('*', cors())
    app.get('/api', (await import('../src/service/api.js')).default)
})

afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
    vi.useRealTimers()
})

test.each(['song', 'playlist', 'pic', 'lrc', 'artist', 'search'])(
    '%s delegates to the existing NetEase provider', async type => {
        const Providers = (await import('../src/providers/index.js')).default
        const providers = new Providers()
        const original = providers.get('netease')
        const handle = vi.spyOn(original, 'handle').mockResolvedValue('delegated')
        const gd = providers.get('netease_gd')
        expect(gd.support_type).toEqual(original.support_type)
        expect(await gd.handle(type, '123', 'cookie')).toBe('delegated')
        expect(handle).toHaveBeenCalledWith(type, '123', 'cookie')
        expect(fetch).not.toHaveBeenCalled()
    },
)

test('playlist keeps the first 200 songs and links to lazy GD resolution', async () => {
    request.mockImplementation(async (_, url, data) => {
        if (url.endsWith('/playlist/detail')) {
            return { playlist: { trackIds: Array.from({ length: 205 }, (_, i) => ({ id: i + 1 })) } }
        }
        return {
            songs: JSON.parse(data.c).map(({ id }) => ({
                id, name: `Song ${id}`, ar: [{ name: 'Artist' }], al: { picUrl: 'https://cover.example.com/1.jpg' },
            })),
        }
    })
    const response = await app.request(endpoint('7', 'playlist'))
    expect(response.status).toBe(200)
    const songs = await response.json()
    expect(songs).toHaveLength(200)
    expect(songs[0]).toEqual({
        title: 'Song 1', author: 'Artist', pic: 'https://cover.example.com/1.jpg',
        url: endpoint('1'), lrc: endpoint('1', 'lrc'),
    })
    expect(songs[199].url).toBe(endpoint('200'))
    expect(fetch).not.toHaveBeenCalled()
})

test('GD audio is requested server-side and refreshed after the URL cache expires', async () => {
    fetch.mockImplementation(async () => new Response(JSON.stringify({ url: audio_url })))
    const response = await app.request(endpoint())
    expect(response.status).toBe(302)
    expect(response.headers.get('Location')).toBe(audio_url)
    const [url, options] = fetch.mock.calls[0]
    expect(url).toBe('https://music-api.gdstudio.xyz/api.php?types=url&source=netease&id=18520488&br=320')
    expect(options.signal).toBeInstanceOf(AbortSignal)
    expect(request).not.toHaveBeenCalled()

    await app.request(endpoint())
    expect(fetch).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(60000)
    await app.request(endpoint())
    expect(fetch).toHaveBeenCalledTimes(2)
})

test('simultaneous requests for the same song share one GD lookup', async () => {
    let finish
    let started
    const ready = new Promise(resolve => { started = resolve })
    fetch.mockImplementation(() => new Promise(resolve => {
        finish = resolve
        started()
    }))
    const first = app.request(endpoint())
    const second = app.request(endpoint())
    await ready
    expect(fetch).toHaveBeenCalledTimes(1)
    finish(new Response(JSON.stringify({ url: audio_url })))
    const responses = await Promise.all([first, second])
    expect(responses.map(response => response.status)).toEqual([302, 302])
})

test.each([
    ['http://audio.example.com/full.mp3', audio_url],
    ['HTTP://audio.example.com/full.mp3', audio_url],
    ['http://audio.example.com/full.mp3?sign=abc%2Fdef&expires=123', `${audio_url}?sign=abc%2Fdef&expires=123`],
])('GD HTTP audio URLs are upgraded to HTTPS: %s', async (upstream, expected) => {
    fetch.mockImplementation(async () => new Response(JSON.stringify({ url: upstream })))
    const response = await app.request(endpoint())
    expect(response.status).toBe(302)
    expect(response.headers.get('Location')).toBe(expected)
})

test('HTTPS proxy with a path prefix keeps the GD playlist, lyrics and redirect usable', async () => {
    request.mockImplementation(async (_, url) => {
        if (url.endsWith('/playlist/detail')) return { playlist: { trackIds: [{ id: 17 }] } }
        if (url.includes('/song/lyric')) return { lrc: { lyric: '[00:00.000] test lyric' } }
        return { songs: [{ id: 17, name: 'Song', ar: [{ name: 'Artist' }], al: { picUrl: 'https://cover.example.com/1.jpg' } }] }
    })
    fetch.mockImplementation(async () => new Response(JSON.stringify({ url: 'http://audio.example.com/full.mp3' })))
    const headers = { 'X-Forwarded-Host': 'music.example.com/meting', 'X-Forwarded-Proto': 'https, http' }
    // 反向代理卸载 TLS、剥离 /meting 后，应用收到的是内部 HTTP 请求。
    const response = await app.request('http://localhost:3000/api?server=netease_gd&type=playlist&id=7', { headers })
    expect(response.status).toBe(200)
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*')
    const [song] = await response.json()
    expect(song.url).toBe('https://music.example.com/meting/api?server=netease_gd&type=url&id=17')
    expect(song.lrc).toBe('https://music.example.com/meting/api?server=netease_gd&type=lrc&id=17')
    expect(song.pic.startsWith('https://')).toBe(true)
    const lyrics = await app.request(`http://localhost:3000/api${new URL(song.lrc).search}`, { headers })
    expect(lyrics.status).toBe(200)
    expect(lyrics.headers.get('Access-Control-Allow-Origin')).toBe('*')
    expect(await lyrics.text()).toBe('[00:00.000] test lyric')
    const media = await app.request(`http://localhost:3000/api${new URL(song.url).search}`, { headers })
    expect(media.status).toBe(302)
    expect(media.headers.get('Access-Control-Allow-Origin')).toBe('*')
    expect(media.headers.get('Location')).toBe(audio_url)
})

test('unavailable audio is briefly cached and never falls back to a preview', async () => {
    fetch.mockImplementation(async () => new Response(JSON.stringify({ url: '' })))
    expect((await app.request(endpoint())).status).toBe(403)
    expect((await app.request(endpoint())).status).toBe(403)
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(request).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(15000)
    expect((await app.request(endpoint())).status).toBe(403)
    expect(fetch).toHaveBeenCalledTimes(2)
})

test.each([
    ['upstream failure', () => new Response('unavailable', { status: 503 }), 502],
    ['upstream rate limit', () => new Response('limited', { status: 429 }), 503],
    ['invalid JSON', () => new Response('<html>error</html>'), 502],
    ['invalid URL', () => new Response(JSON.stringify({ url: 'javascript:alert(1)' })), 502],
    ['network error', () => { throw new Error('network failure') }, 502],
])('%s returns a controlled error and allows retry after the error cache expires', async (_, result, status) => {
    fetch.mockImplementation(async () => result())
    expect((await app.request(endpoint())).status).toBe(status)
    expect((await app.request(endpoint())).status).toBe(status)
    expect(fetch).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(15000)
    fetch.mockImplementation(async () => new Response(JSON.stringify({ url: audio_url })))
    expect((await app.request(endpoint())).status).toBe(302)
    expect(fetch).toHaveBeenCalledTimes(2)
})

test('a GD request that hangs is aborted after 15 seconds', async () => {
    fetch.mockImplementation((_, { signal }) => new Promise((resolve, reject) => {
        signal.addEventListener('abort', () => reject(new Error('aborted')))
    }))
    const response = app.request(endpoint())
    await vi.advanceTimersByTimeAsync(15000)
    expect((await response).status).toBe(504)
    expect(fetch.mock.calls[0][1].signal.aborted).toBe(true)
})

test('the rolling GD budget is shared across requests and cached songs remain playable', async () => {
    fetch.mockImplementation(async () => new Response(JSON.stringify({ url: audio_url })))
    for (let id = 1; id <= 50; id++) {
        expect((await app.request(endpoint(String(id)))).status).toBe(302)
    }
    expect((await app.request(endpoint('1'))).status).toBe(302)
    const limited = await app.request(endpoint('51'))
    expect(limited.status).toBe(503)
    expect(limited.headers.get('Retry-After')).toBe('300')
    expect(fetch).toHaveBeenCalledTimes(50)
    await vi.advanceTimersByTimeAsync(300000)
    expect((await app.request(endpoint('51'))).status).toBe(302)
})

test('invalid song IDs do not reach GD', async () => {
    expect((await app.request(endpoint('invalid'))).status).toBe(400)
    expect(fetch).not.toHaveBeenCalled()
})

test('the original NetEase source still uses its existing audio resolver', async () => {
    request.mockResolvedValue({ data: [{ url: 'https://netease.example.com/preview.mp3' }] })
    const response = await app.request(endpoint('18520488', 'url', 'netease'))
    expect(response.status).toBe(302)
    expect(response.headers.get('Location')).toBe('https://netease.example.com/preview.mp3')
    expect(fetch).not.toHaveBeenCalled()
})
