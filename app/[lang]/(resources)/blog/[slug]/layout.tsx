import { notFound } from 'next/navigation'

import { getPostDate } from '@/app/[lang]/_utils/getPostDate'
import { getStrapiImageUrl } from '@/app/[lang]/_utils/getStrapiImageUrl'
import { strapiServerFetch } from '@/app/[lang]/_utils/strapiServer'

import type { Metadata } from 'next'

/************************************************************************************************
 * Layout component for blog post pages
 * Handles metadata generation for SEO and social sharing
 * Uses Next.js 13+ Metadata API
 ************************************************************************************************/
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params
  const data = await strapiServerFetch(
    `posts?filters[slug][$eq]=${encodeURIComponent(slug)}&fields[0]=summary&fields[2]=tags&fields[3]=title&fields[4]=createdAt&populate[0]=featuredImg`
  ).then(async (res) => res.json())

  const post = data.data[0]

  if (!post) {
    return notFound()
  }

  const imageUrl = post.featuredImg?.formats?.thumbnail?.url || post.featuredImg?.url
  const metadata: Metadata = {
    title: `${post.title} | ShapeShift Blog`,
    description: post.summary || `Read ${post.title} on ShapeShift Blog`,
    keywords: Array.isArray(post.tags) ? post.tags.join(', ') : post.tags,
    openGraph: {
      title: post.title,
      description: post.summary,
      type: 'article',
      publishedTime: getPostDate(post),
      authors: ['ShapeShift'],
      tags: Array.isArray(post.tags) ? post.tags : [post.tags],
    },
    twitter: {
      card: 'summary_large_image',
      title: post.title,
      description: post.summary || `Read ${post.title} on ShapeShift Blog`,
    },
  }

  if (imageUrl) {
    metadata.openGraph!.images = [
      {
        url: getStrapiImageUrl(imageUrl),
      },
    ]
    metadata.twitter!.images = [
      {
        url: getStrapiImageUrl(imageUrl),
      },
    ]
  }

  return metadata
}

export default function BlogPostLayout({ children }: { children: React.ReactNode }): React.ReactNode {
  return children
}
