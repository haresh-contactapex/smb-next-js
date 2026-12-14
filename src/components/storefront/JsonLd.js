import { serializeJsonLd } from "@/lib/shared/structuredData";

// One <script type="application/ld+json"> per schema object (nothing rendered for an empty one).
export default function JsonLd({ data }) {
  const items = (Array.isArray(data) ? data : [data]).filter(Boolean);
  return items.map((item, index) => (
    <script key={index} type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(item) }} />
  ));
}
