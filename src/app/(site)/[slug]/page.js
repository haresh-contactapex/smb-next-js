import { cache } from "react";
import { notFound } from "next/navigation";
import Breadcrumb from "@/components/storefront/Breadcrumb";
import CmsEmbeds from "@/components/storefront/CmsEmbeds";
import { getPublishedCmsPage } from "@/lib/cms";
import { utilityCssFor } from "@/lib/utilityCss";
import JsonLd from "@/components/storefront/JsonLd";
import { loadSchemaContext } from "@/lib/structuredData";
import { breadcrumbSchema, webPageSchema } from "@/lib/shared/structuredData";

// Content pages written in the admin panel under CMS (About Us, Privacy Policy, Ring
// Size Calculator ...). Next serves the storefront's own routes (/cart, /collections/...)
// before this one, and the CMS never lets a page take one of those URLs (see
// src/lib/cmsRules.js). A draft or unknown page is a 404. Reads live data, so it is
// never prerendered. See docs/cms/cms.md.
export const dynamic = "force-dynamic";

// A landing page (the Wedding Band pages) runs edge to edge with no heading band, and its first heading becomes the
// page's <h1>. It is a page that opens with a cms-hero table (a picture and text), or that holds a cms-split table
// (two colour-blocked halves) after an introduction. A page written as its own HTML opts in with a first element
// of <div class="smb-landing">, and is expected to carry its own <h1>.
const isLandingPage = (html) =>
  html.startsWith('<div class="smb-landing') || html.startsWith('<table class="cms-hero">') || html.startsWith('<table class="cms-luxe-hero">') || html.includes('<table class="cms-split">');

// CMS bodies carry no default typography class: they are styled by the site's own CSS and the
// classes written in the HTML. The Contact page is the exception. Its two-panel layout (the
// cms-contact table in storefront.css) is written under .cms-content, so a page holding it gets
// that class back.
const usesContentStyles = (html) => html.includes('<table class="cms-contact"');

// One lookup per request, shared by generateMetadata and the page.
const loadPage = cache(async (slug) => getPublishedCmsPage(slug));

export async function generateMetadata({ params }) {
  const { slug } = await params;
  const page = await loadPage(slug);
  if (!page) return { title: "Page not found | shopweddingband.com" };
  return {
    title: page.seoTitle || `${page.title} | shopweddingband.com`,
    description: page.seoDescription || undefined,
  };
}

export default async function CmsContentPage({ params }) {
  const { slug } = await params;
  const page = await loadPage(slug);
  if (!page) notFound();

  // Tailwind classes typed into the page (ml-[40px], text-[#376d99]) get their CSS here, built from the page's own HTML.
  const utilityCss = await utilityCssFor(page.contentHtml);
  const styles = utilityCss && <style dangerouslySetInnerHTML={{ __html: utilityCss }} />;
  const schemaCtx = await loadSchemaContext().catch(() => null);
  const schema = schemaCtx
    ? [webPageSchema(page, schemaCtx), breadcrumbSchema([{ label: "Home", href: "/" }, { label: page.title }], schemaCtx, `/${page.slug}`)]
    : [];
  const embeds = page.contentHtml.includes("cms-embed-") && <CmsEmbeds target="cms-article" />;

  if (isLandingPage(page.contentHtml)) {
    // The editor writes headings as h2-h4, so the first heading is promoted here. If the page has none, the title still gets an h1.
    const html = page.contentHtml.includes("<h1") ? page.contentHtml : page.contentHtml.replace(/<h2([ >])/, "<h1$1").replace("</h2>", "</h1>");
    return (
      <div className="w-full bg-white">
        <JsonLd data={schema} />
        {styles}
        {!html.includes("<h1") && <h1 className="sr-only">{page.title}</h1>}
        <article id="cms-article" className="cms-wide" dangerouslySetInnerHTML={{ __html: html }} />
        {embeds}
      </div>
    );
  }

  return (
    <div className="w-full bg-white">
      <JsonLd data={schema} />
      {styles}
      {/* Heading band: the title with the breadcrumb under it. The rounded top
          corners match the curve the header uses into the announcement bar. */}
      <div className="bg-[#faf7f2] rounded-t-[32px] sm:rounded-t-[50px] px-4 pt-10 sm:pt-14 pb-16 sm:pb-24">
        <h1
          className="mx-auto max-w-4xl text-center text-[30px] sm:text-[40px] font-normal text-[#333333] leading-tight"
          style={{ fontFamily: "var(--font-display), serif" }}
        >
          {page.title}
        </h1>
        <Breadcrumb
          centered
          className="max-w-4xl text-[14px] sm:text-[15px]"
          items={[{ label: "Home", href: "/" }, { label: page.title }]}
        />
      </div>

      {/* The content rises up into the band with rounded top corners instead of the
          band rounding its own bottom corners: the same trick the hero banner uses
          elsewhere, and the mirror image of the band rounding itself (which reads
          backwards — the curve has to belong to the element coming up from below,
          not the one it's rising into). The padding added here cancels the negative
          margin so the article's own spacing underneath is unchanged. */}
      <div className="relative z-10 -mt-[32px] sm:-mt-[50px] pt-[32px] sm:pt-[50px] rounded-t-[32px] sm:rounded-t-[50px] bg-white">
        {/* The body was cleaned by the CMS allowlist sanitizer when saved and again when read. */}
        <article id="cms-article" className={`${usesContentStyles(page.contentHtml) ? "cms-content " : ""}mx-auto max-w-[1000px] px-4 sm:px-8 py-10 sm:py-14`} dangerouslySetInnerHTML={{ __html: page.contentHtml }} />
        {/* A page can hold a placeholder for an interactive part (the contact form); only those pages load the code for it. */}
        {embeds}
      </div>
    </div>
  );
}
