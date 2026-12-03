import type { TBlogPost } from '@/app/[lang]/_components/strapi/types'

// Strapi 5 resets publishedAt (and id) on every republish; createdAt survives edits.
export function getPostDate(post: Pick<TBlogPost, 'createdAt'>): string {
  return post.createdAt
}
