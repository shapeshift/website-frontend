import { defineRailway, github, project, service } from 'railway/iac'

const branchByEnvironment: Record<string, string> = {
  production: 'main',
  develop: 'develop',
}

export default defineRailway((ctx) => {
  const environment = ctx.environment ?? ''

  const branch = branchByEnvironment[environment]
  if (!branch) throw new Error(`No website-frontend deploy branch for Railway environment "${environment}"`)

  const websiteFrontend = service('website-frontend', {
    source: github('shapeshift/website-frontend', { branch, checkSuites: true }),
    build: {
      builder: 'RAILPACK',
      buildCommand: 'bun install --frozen-lockfile && bun run build',
      watchPatterns: [
        'app/**',
        'public/**',
        'package.json',
        'bun.lockb',
        'next.config.ts',
        'tailwind.config.ts',
        'postcss.config.mjs',
        'tsconfig.json',
        'middleware.ts',
        '.nvmrc',
      ],
    },
    deploy: {
      startCommand: 'bun run start',
      healthcheckPath: '/',
      restartPolicyType: 'ALWAYS',
      // eslint-disable-next-line @typescript-eslint/naming-convention
      multiRegionConfig: { 'us-west2': { numReplicas: 1 } },
    },
  })

  // railway@3.20.3 types lack `variables`, which the CLI reads; a non-literal skips the excess-property check
  const definition = { variables: { managed: false }, resources: [websiteFrontend] }

  return project('website-frontend', definition)
})
