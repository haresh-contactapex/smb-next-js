import BlogListingView from "@/components/storefront/blog/BlogListingView";
import { listPublishedBlogCategories, listPublishedBlogPosts } from "@/lib/blog";
import { BLOG_INDEX_PATH } from "@/lib/blogRules";
import JsonLd from "@/components/storefront/JsonLd";
import { loadSchemaContext } from "@/lib/structuredData";
import { breadcrumbSchema, blogListingSchema } from "@/lib/shared/structuredData";

// The blog index: every published post, newest first, nine to a page (?page=2 ...).
// Posts are written in the admin panel under Blog. Reads live data, so it is never
// prerendered. See docs/blog/blog.md.
export const dynamic = "force-dynamic";

export const metadata = {
  title: { absolute: "Wedding Band Blog: Buying Guides, Styles, Metals & Sizing" },
  description:
    "Read our free wedding band blog for guides on ring sizing, metals, eternity band settings, comfort fit plus styles, so you can choose the right band with confidence.",
};

export default async function BlogIndexPage({ searchParams }) {
  const { page } = await searchParams;
  const [result, categories] = await Promise.all([
    listPublishedBlogPosts({ page: Number(page) || 1 }),
    listPublishedBlogCategories(),
  ]);

  const schemaCtx = await loadSchemaContext().catch(() => null);
  const breadcrumb = [{ label: "Home", href: "/" }, { label: "Blog" }];
  const schema = schemaCtx
    ? [
        blogListingSchema({ type: "Blog", name: "Blog", path: BLOG_INDEX_PATH, description: metadata.description, posts: result.posts }, schemaCtx),
        breadcrumbSchema(breadcrumb, schemaCtx, BLOG_INDEX_PATH),
      ]
    : [];

  return (
    <>
      <JsonLd data={schema} />
      <BlogListingView
      title="Blog"
      breadcrumb={breadcrumb}
      categories={categories}
      basePath={BLOG_INDEX_PATH}
      result={result}
    />
    </>
  );
}
