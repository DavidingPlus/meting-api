import { HTTPException } from 'hono/http-exception'

const cache = new Map()
const pending = new Map()
const request_times = []
const WINDOW_MS = 5 * 60 * 1000

async function resolve_url(id) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 15000)
    try {
        const query = new URLSearchParams({ types: 'url', source: 'netease', id, br: '320' })
        const response = await fetch(`https://music-api.gdstudio.xyz/api.php?${query}`, {
            signal: controller.signal,
        })
        if (!response.ok) {
            throw new HTTPException(response.status === 429 ? 503 : 502, {
                message: `GD audio service returned HTTP ${response.status}`,
            })
        }
        const data = await response.json()
        if (!data?.url) return ''
        const url = new URL(data.url)
        if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
            throw new Error('Invalid audio URL')
        }
        // 避免 HTTPS 页面被重定向到 HTTP 音频，与网易云原音源保持一致。
        url.protocol = 'https:'
        return url.href
    } catch (error) {
        if (error instanceof HTTPException) throw error
        throw new HTTPException(controller.signal.aborted ? 504 : 502, {
            message: controller.signal.aborted ? 'GD audio request timed out' : 'GD audio response unavailable or invalid',
        })
    } finally {
        clearTimeout(timer)
    }
}

export const get_song_url = async (id) => {
    if (!/^\d{1,20}$/.test(id)) {
        throw new HTTPException(400, { message: 'Invalid NetEase song ID' })
    }
    id = String(id)
    const now = Date.now()
    for (const [key, entry] of cache) {
        if (entry.expires <= now) cache.delete(key)
    }
    const cached = cache.get(id)
    if (cached) {
        if (cached.error) throw cached.error
        return cached.url
    }
    if (pending.has(id)) return pending.get(id)

    // GD 限制每 5 分钟 50 次；缓存和限流跨 Providers 实例共享。
    // shortcut: 计数仅在单进程内共享，多进程共用出口 IP 时需共享限流。
    while (request_times.length && request_times[0] <= now - WINDOW_MS) request_times.shift()
    if (request_times.length >= 50) {
        throw new HTTPException(503, {
            res: new Response('GD audio request limit reached; try again later', {
                status: 503,
                headers: { 'Retry-After': String(Math.ceil((request_times[0] + WINDOW_MS - now) / 1000)) },
            }),
        })
    }
    request_times.push(now)

    const promise = resolve_url(id).then(url => {
        // 音频外链会过期；空结果短暂缓存，避免重复解析无法播放的歌曲。
        cache.set(id, { url, expires: Date.now() + (url ? 60000 : 15000) })
        return url
    }, error => {
        cache.set(id, { error, expires: Date.now() + 15000 })
        throw error
    }).finally(() => pending.delete(id))
    pending.set(id, promise)
    return promise
}
