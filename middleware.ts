import { NextResponse } from 'next/server'

import {
  DEFAULT_LANGUAGE,
  DEPRECATED_LANGUAGES,
  SUPPORTED_LANGUAGES,
  getLanguageFromPath,
} from '@/app/[lang]/_utils/i18nconfig'

import type { NextRequest } from 'next/server'

const strapiHostname = process.env.NEXT_PUBLIC_STRAPI_URL ? new URL(process.env.NEXT_PUBLIC_STRAPI_URL).hostname : null

/**
 * Extract language from subdomain if present
 */
function extractLanguageFromSubdomain(hostname: string): string | null {
  const hostParts = hostname.split('.')

  if (hostParts.length <= 2) {
    return null
  }

  const possibleLang = hostParts[0]
  const isValidLanguage = SUPPORTED_LANGUAGES.some((lang) => lang.code === possibleLang)
  const isValidDeprecatedLanguage = DEPRECATED_LANGUAGES.includes(possibleLang)

  return isValidLanguage || isValidDeprecatedLanguage ? possibleLang : null
}

/**
 * Check if pathname contains a locale
 */
function hasLocaleInPath(pathname: string): boolean {
  return SUPPORTED_LANGUAGES.some((lang) => pathname.startsWith(`/${lang.code}/`) || pathname === `/${lang.code}`)
}

/**
 * Strip a leading locale segment (e.g. /en/trade -> /trade) so route checks work with or without one
 */
function stripLocale(pathname: string): string {
  return SUPPORTED_LANGUAGES.reduce(
    (path, lang) => (path.startsWith(`/${lang.code}/`) ? path.slice(lang.code.length + 1) : path),
    pathname
  )
}

/**
 * Check if pathname is the developers page (with or without a locale prefix)
 */
function isDevelopersPath(pathname: string): boolean {
  const withoutLocale = stripLocale(pathname)
  return withoutLocale === '/developers' || withoutLocale.startsWith('/developers/')
}

/**
 * Create headers with locale information
 */
function createLocaleHeaders(requestHeaders: Headers, pathname: string, locale: string): Headers {
  const headers = new Headers(requestHeaders)
  headers.set('x-current-path', pathname)
  headers.set('x-locale', locale)
  return headers
}

/**
 * Set locale cookie on response
 */
function setLocaleCookie(response: NextResponse, locale: string): void {
  response.cookies.set('locale', locale, {
    httpOnly: false,
    sameSite: 'lax',
    path: '/',
    maxAge: 60 * 60 * 24 * 365, // 1 year
  })
}

/**
 * Handle subdomain-based language redirect
 */
function handleSubdomainRedirect(request: NextRequest, hostname: string, subdomainLang: string): NextResponse {
  const hostParts = hostname.split('.')
  const mainDomain = hostParts.slice(1).join('.')

  const newUrl = new URL(request.url)
  newUrl.hostname = mainDomain

  // Redirect deprecated languages to default language without prefix
  if (DEPRECATED_LANGUAGES.includes(subdomainLang)) {
    newUrl.pathname = request.nextUrl.pathname // Preserve path
    return NextResponse.redirect(newUrl, 301)
  }

  newUrl.pathname = `/${subdomainLang}${request.nextUrl.pathname}`

  return NextResponse.redirect(newUrl, 301)
}

/**
 * Handle locale-based routing logic
 */
function handleLocaleRouting(
  request: NextRequest,
  response: NextResponse,
  locale: string,
  pathHasLocale: boolean
): NextResponse {
  const pathname = request.nextUrl.pathname

  // If path has locale, return as is (Next.js will handle the routing)
  if (pathHasLocale) {
    console.log('returning response - path has locale')
    return response
  }

  // If no locale in path and it's the default language, rewrite to include it
  if (locale === DEFAULT_LANGUAGE) {
    request.nextUrl.pathname = `/${DEFAULT_LANGUAGE}${pathname}`
    console.log('rewriting to', request.nextUrl.pathname)
    // NextResponse.rewrite() creates a brand-new response, so headers (e.g. the CSP header) and
    // cookies already set on `response` need to be copied forward explicitly or they're lost.
    const rewrittenResponse = NextResponse.rewrite(request.nextUrl)
    response.headers.forEach((value, key) => {
      rewrittenResponse.headers.set(key, value)
    })
    response.cookies.getAll().forEach((cookie) => {
      rewrittenResponse.cookies.set(cookie)
    })
    return rewrittenResponse
  }

  // Redirect to include locale in path for non-default languages
  request.nextUrl.pathname = `/${locale}${pathname}`
  console.log('redirecting to', request.nextUrl.pathname)
  return NextResponse.redirect(request.nextUrl)
}

export function middleware(request: NextRequest): NextResponse {
  const pathname = request.nextUrl.pathname
  const hostname = request.headers.get('host') || ''

  const isDevelopment = process.env.NODE_ENV === 'development'
  // Production uses a per-request nonce. Development needs eval/inline scripts for the Next.js
  // runtime; omitting the nonce there also avoids a browser-normalized nonce hydration mismatch.
  const nonce = Buffer.from(crypto.randomUUID()).toString('base64')

  // Check for language subdomain
  const subdomainLang = extractLanguageFromSubdomain(hostname)

  // Handle subdomain-based language redirect
  if (subdomainLang && subdomainLang !== DEFAULT_LANGUAGE) {
    return handleSubdomainRedirect(request, hostname, subdomainLang)
  }

  // Check if path has locale
  const isPathWithLocale = hasLocaleInPath(pathname)

  // Get saved locale from cookie
  const savedLocale = request.cookies.get('locale')?.value

  // Get browser language
  const acceptLanguage = request.headers.get('accept-language') || ''
  const browserLang = acceptLanguage.split(',')[0]?.split('-')[0]?.toLowerCase()
  const isBrowserLangSupported = SUPPORTED_LANGUAGES.some((lang) => lang.code === browserLang)

  // Determine locale priority: URL path > saved cookie > browser language > default
  let locale: string
  if (isPathWithLocale) {
    locale = getLanguageFromPath(pathname) || DEFAULT_LANGUAGE
  } else if (savedLocale && SUPPORTED_LANGUAGES.some((lang) => lang.code === savedLocale)) {
    locale = savedLocale
  } else if (!savedLocale && isBrowserLangSupported && browserLang) {
    // Only use browser language if no cookie is set
    locale = browserLang
  } else {
    locale = DEFAULT_LANGUAGE
  }

  // Create response with locale headers and nonce
  const headers = createLocaleHeaders(request.headers, pathname, locale)
  if (!isDevelopment) headers.set('x-nonce', nonce)
  const response = NextResponse.next({ headers })

  // Only set locale cookie if user explicitly changed language (cookie already exists)
  // This prevents auto-setting cookie based on browser language
  if (savedLocale) {
    setLocaleCookie(response, locale)
  }

  // Set the CSP header with the nonce
  const scriptPolicy = isDevelopment
    ? "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://api.hypelab.com https://app.chatwoot.com https://widget.chatwoot.com https://cdn.weglot.com"
    : `script-src 'self' 'nonce-${nonce}' https://api.hypelab.com https://app.chatwoot.com https://widget.chatwoot.com https://cdn.weglot.com`
  // The developers embed needs market data plus AppKit's API, RPC, telemetry and relay.
  // Keep these scoped to this page. WalletConnect/Reown use wildcards (see below).
  //
  // - *.shapeshift.com: the swap API, app redirects, and the per-chain RPC proxies
  //   (api.<chain>.shapeshift.com) the widget's viem clients use to poll EVM tx status and read
  //   balances. New chains land as new subdomains, so allow the wildcard rather than chasing each.
  // - rpc.monad.xyz / mainnet.megaeth.com / rpc.hyperliquid.xyz / rpc.plasma.to /
  //   rpc.katana.network: viem's default RPCs for the EVM chains ShapeShift has no proxy for.
  // - mempool.space: Bitcoin balance + tx status.
  // - api.mainnet-beta.solana.com: the widget's Solana fallback when AppKit has no connection.
  // Without these, status polling silently retries forever and BTC/SOL balances render as empty.
  const developersFontSrc = isDevelopersPath(pathname) ? ' https://fonts.reown.com' : ''
  // WalletConnect / Reown hosts are wildcards on purpose. widget.shapeshift.com ships with no CSP;
  // pinning exact hosts here dropped echo.walletconnect.com and secure-mobile.walletconnect.* —
  // the paths AppKit uses to deliver session requests (including eth_chainId / eth_sendTransaction)
  // to a mobile wallet. New WC subdomains should not require a CSP chase.
  const developersConnectSrc = isDevelopersPath(pathname)
    ? ' https://*.shapeshift.com https://api.coingecko.com https://rpc.monad.xyz https://mainnet.megaeth.com https://rpc.hyperliquid.xyz https://rpc.plasma.to https://rpc.katana.network https://mempool.space https://api.mainnet-beta.solana.com https://api.web3modal.org https://*.walletconnect.org https://*.walletconnect.com wss://*.walletconnect.org wss://*.walletconnect.com https://*.reown.com'
    : ''
  const developersFrameSrc = isDevelopersPath(pathname)
    ? ' https://*.walletconnect.org https://*.walletconnect.com https://verify.walletconnect.org https://verify.walletconnect.com'
    : ''
  // The Buy Crypto card on /trade embeds Onramper. CSP is fixed to the first document response:
  // a client-side navigation to /trade keeps the homepage policy, so these origins have to be
  // allowed on every page. This header replaces (not merges with) any route-level CSP.
  const onramperFrameSrc = ' https://buy.onramper.com https://widget.onramper.com'
  // Video embeds in Strapi blog post content (YouTube, Embedly-wrapped X videos).
  const blogEmbedFrameSrc = ' https://www.youtube.com https://www.youtube-nocookie.com https://cdn.embedly.com'
  // Coinbase Wallet SDK / Base Account SDK (pulled in transitively by the swap widget's wagmi
  // connectors) inject their own inline bootstrap <script> tags, which our own nonce doesn't cover.
  // 'strict-dynamic' lets scripts loaded by an already-nonce-trusted script (the widget bundle
  // itself) delegate that trust onward, without weakening script-src for any other route. Only
  // meaningful paired with a nonce (dev mode's script-src has none) -- per the CSP spec,
  // 'strict-dynamic' with no nonce/hash present disables ALL host-based allowlisting and
  // 'unsafe-inline', blocking every script on the page, not just the ones it's meant to loosen.
  const developersScriptSrc = isDevelopersPath(pathname) && !isDevelopment ? " 'strict-dynamic'" : ''
  const cspHeader = `default-src 'self'; ${scriptPolicy}${developersScriptSrc}; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdn.weglot.com; font-src 'self' https://fonts.gstatic.com${developersFontSrc}; img-src 'self' data: https: blob:; media-src 'self' https:; connect-src 'self' https://api.hypelab.com https://app.chatwoot.com https://widget.chatwoot.com ${strapiHostname} https://cdn.weglot.com https://api.weglot.com https://cdn-api-weglot.com wss://app.chatwoot.com  https://api.thorchain.shapeshift.com${developersConnectSrc}; frame-src 'self' https://widget.chatwoot.com https://app.chatwoot.com${developersFrameSrc}${onramperFrameSrc}${blogEmbedFrameSrc}; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self' https://app.chatwoot.com; frame-ancestors 'self'; upgrade-insecure-requests;`
  response.headers.set('Content-Security-Policy', cspHeader)

  // Handle locale routing
  return handleLocaleRouting(request, response, locale, isPathWithLocale)
}

export const config = {
  matcher: [
    /*
     * Match all request paths except for the ones starting with:
     * - api (API routes)
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico, sitemap.xml, robots.txt
     * - public assets with extensions (images, fonts, etc.)
     */
    '/((?!api|_next/static|_next/image|favicon.ico|sitemap.xml|robots.txt|.*\\.(?:svg|png|jpg|jpeg|gif|webp|webmanifest|ico|css|js|woff|woff2|ttf|otf)).*)',
  ],
}
