import { socialMeta } from "@/lib/socialMeta";
import { cache } from "react";
import { notFound, permanentRedirect } from "next/navigation";
import { getPublishedBlogPost } from "@/lib/blog";
import BlogPostView from "@/components/storefront/blog/BlogPostView";
import { BLOG_BODY_ID, blogPostPath } from "@/lib/blogRules";
import { getSiteOrigin } from "@/lib/siteUrl";
import { utilityCssFor } from "@/lib/utilityCss";
import JsonLd from "@/components/storefront/JsonLd";
import { loadSchemaContext } from "@/lib/structuredData";
import { breadcrumbSchema, blogPostingSchema } from "@/lib/shared/structuredData";
import { BLOG_INDEX_PATH, blogCategoryPath } from "@/lib/blogRules";

// A blog post written in the admin panel under Blog (/blogs/<category>/<handle>, the
// address the old store used). A draft, scheduled or unknown post is a 404; a post that
// has moved to another category redirects to its new address. Reads live data, so it
// is never prerendered. See docs/blog/blog.md.
export const dynamic = "force-dynamic";

// One lookup per request, shared by generateMetadata and the page.
const loadPost = cache(async (handle) => getPublishedBlogPost(handle));

export async function generateMetadata({ params }) {
  const { handle } = await params;
  const post = await loadPost(handle);
  if (!post) return { title: "Page not found | shopweddingband.com" };

  const origin = await getSiteOrigin();
  const title = post.seoTitle || `${post.title} | shopweddingband.com`;
  const description = post.seoDescription || post.excerpt || undefined;
  return {
    ...(origin ? { metadataBase: new URL(origin) } : {}),
    title,
    description,
    ...(await socialMeta({
      image: post.featuredImageUrl && origin ? { url: post.featuredImageUrl, alt: post.featuredImageAlt || post.title } : undefined,
      type: "article",
      extraOpenGraph: {
        title,
        description,
        publishedTime: post.publishedOn || undefined,
        authors: post.author ? [post.author] : undefined,
      },
    })),
  };
}

export default async function BlogPostPage({ params }) {
  const { category, handle } = await params;
  const post = await loadPost(handle);
  if (!post) notFound();
  if (post.categorySlug !== category) permanentRedirect(blogPostPath(post.categorySlug, post.slug));

  const [origin, utilityCss, schemaCtx] = await Promise.all([
    getSiteOrigin(),
    utilityCssFor(post.contentHtml, `#${BLOG_BODY_ID}`),
    loadSchemaContext().catch(() => null),
  ]);
  const schema = schemaCtx
    ? [
        blogPostingSchema(post, schemaCtx),
        breadcrumbSchema(
          [
            { label: "Home", href: "/" },
            { label: "Blog", href: BLOG_INDEX_PATH },
            { label: post.category || post.categorySlug, href: blogCategoryPath(post.categorySlug) },
            { label: post.title },
          ],
          schemaCtx,
          blogPostPath(post.categorySlug, post.slug),
        ),
      ]
    : [];

  return (
    <>
      <JsonLd data={schema} />
      <BlogPostView post={post} origin={origin} utilityCss={utilityCss} />
    </>
  );
}
