import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { get_url } from '../src/util.js'
import api from '../src/service/api.js'
import Providers from '../src/providers/index.js'

beforeEach(() => vi.stubEnv('RUNTIME', 'node'))
afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
})

test.each([
    ['direct HTTP', 'http://localhost:3000/api?type=playlist', {}, 'http://localhost:3000/api'],
    ['direct HTTPS', 'https://music.example.com/api?type=playlist', {}, 'https://music.example.com/api'],
    ['HTTPS proxy', 'http://localhost:3000/api?type=playlist', {
        'X-Forwarded-Host': 'music.example.com', 'X-Forwarded-Proto': 'https',
    }, 'https://music.example.com/api'],
    ['protocol without forwarded host', 'http://music.example.com/api', {
        'X-Forwarded-Proto': 'https',
    }, 'https://music.example.com/api'],
    ['forwarded host on HTTPS', 'https://localhost/api', {
        'X-Forwarded-Host': 'music.example.com:8443',
    }, 'https://music.example.com:8443/api'],
    ['HTTP proxy', 'https://localhost/api', {
        'X-Forwarded-Host': 'music.example.com', 'X-Forwarded-Proto': 'http',
    }, 'http://music.example.com/api'],
    ['proxy chain', 'http://localhost/api', {
        'X-Forwarded-Host': 'music.example.com', 'X-Forwarded-Proto': 'https, http',
    }, 'https://music.example.com/api'],
    ['forwarded URL', 'http://localhost/api', {
        'X-Forwarded-Url': 'https://music.example.com',
    }, 'https://music.example.com/api'],
    ['invalid forwarded protocol', 'https://localhost/api', {
        'X-Forwarded-Host': 'music.example.com', 'X-Forwarded-Proto': 'javascript',
    }, 'https://music.example.com/api'],
])('public URL uses the correct protocol: %s', async (_, url, headers, expected) => {
    const app = new Hono()
    app.get('/api', c => c.text(get_url(c)))
    const response = await app.request(url, { headers })
    expect(response.status).toBe(200)
    expect(await response.text()).toBe(expected)
})

test('Vercel keeps HTTPS when no forwarded protocol is supplied', async () => {
    vi.stubEnv('RUNTIME', 'vercel')
    const app = new Hono()
    app.get('/api', c => c.text(get_url(c)))
    const response = await app.request('http://music.example.com/api')
    expect(await response.text()).toBe('https://music.example.com/api')
})

test.each(['netease', 'netease_gd'])('playlist behind an HTTPS proxy returns usable HTTPS lyric and media links: %s', async server => {
    const lyric = '[00:00.000] test lyric'
    const handle = vi.fn(async type => type === 'lrc'
        ? { lyric, tlyric: '' }
        : [{ title: 'test song', author: 'test artist', url: 1360465540, pic: 123, lrc: 1360465540 }])
    vi.spyOn(Providers.prototype, 'get').mockReturnValue({ support_type: ['playlist', 'lrc'], handle })
    const app = new Hono()
    app.use('*', cors())
    app.get('/api', api)
    const headers = { 'X-Forwarded-Host': 'music.example.com', 'X-Forwarded-Proto': 'https' }
    const response = await app.request(`http://localhost:3000/api?server=${server}&type=playlist&id=4894397554`, { headers })
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*')
    const [song] = await response.json()
    expect(song.url).toBe(`https://music.example.com/api?server=${server}&type=url&id=1360465540`)
    expect(song.pic).toBe(`https://music.example.com/api?server=${server}&type=pic&id=123`)
    expect(song.lrc).toBe(`https://music.example.com/api?server=${server}&type=lrc&id=1360465540`)
    const lyricResponse = await app.request(song.lrc)
    expect(lyricResponse.status).toBe(200)
    expect(lyricResponse.headers.get('Access-Control-Allow-Origin')).toBe('*')
    expect(await lyricResponse.text()).toBe(lyric)
})
