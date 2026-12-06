// sw.js — кэш статики для офлайн-режима

const CACHE_VERSION = 'salary-v1'
const CACHE_URLS = [
  './',
  './index.html',
  './style.css',
  './manifest.json',
  './js/holidays.js',
  './js/calc.js',
  './js/drive.js',
  './js/storage.js',
  './js/app.js',
  './js/pdf.js',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-512-maskable.png'
]

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_VERSION).then((cache) => cache.addAll(CACHE_URLS))
  )
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.filter((k) => k !== CACHE_VERSION).map((k) => caches.delete(k))
      )
    )
  )
  self.clients.claim()
})

self.addEventListener('fetch', (event) => {
  const req = event.request
  const url = new URL(req.url)

  if (url.hostname.includes('googleapis.com') ||
      url.hostname.includes('accounts.google.com') ||
      url.hostname.includes('cdnjs.cloudflare.com')) {
    return
  }

  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) return cached
      return fetch(req).then((res) => {
        if (req.method === 'GET' && res.ok && url.origin === self.location.origin) {
          const clone = res.clone()
          caches.open(CACHE_VERSION).then((cache) => cache.put(req, clone))
        }
        return res
      }).catch(() => {
        if (req.mode === 'navigate') {
          return caches.match('./index.html')
        }
      })
    })
  )
})

self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting()
})