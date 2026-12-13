import { Plus } from "lucide-react";
import type { PaletteConfig } from "../data/kuroData";
import { HOME_FAQ } from "../data/faq";

interface FaqSectionProps {
  palette: PaletteConfig;
}

export function FaqSection({ palette }: FaqSectionProps) {
  return (
    <section id="faq" aria-labelledby="faq-heading" className="py-16 sm:py-24">
      <div className="u-shell grid grid-cols-1 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] gap-10 lg:gap-[96px] items-start">
        <div className="lg:sticky lg:top-28">
          <span
            className="inline-flex items-center rounded-full bg-[#2a2a2a] px-3 py-1.5 text-[12px] font-semibold mb-7"
            style={{ color: palette.accentHex }}
          >
            FAQ
          </span>
          <h2
            id="faq-heading"
            className="font-semibold text-[38px] sm:text-[50px] leading-[1.02] tracking-[-0.058em] text-[#f5f5f5]"
            style={{ textWrap: "balance" }}
          >
            Questions about Kuro
          </h2>
          <p className="mt-6 max-w-[440px] text-[17px] leading-[1.62] text-[#b4b4b4]">
            Everything people ask before switching to an all-in-one game launcher.
          </p>
        </div>

        <div className="space-y-3">
          {HOME_FAQ.map((item) => (
            <details
              key={item.question}
              className="group rounded-[22px] bg-[#2a2a2a] open:bg-[#2e2e2e] transition-colors"
            >
              <summary className="flex cursor-pointer list-none items-center justify-between gap-6 px-6 py-5 [&::-webkit-details-marker]:hidden">
                <h3 className="text-[17px] sm:text-[19px] font-semibold leading-[1.3] tracking-[-0.02em] text-[#f5f5f5]">
                  {item.question}
                </h3>
                <Plus
                  aria-hidden="true"
                  className="w-5 h-5 shrink-0 transition-transform duration-200 group-open:rotate-45"
                  style={{ color: palette.accentHex }}
                />
              </summary>
              <p className="px-6 pb-6 -mt-1 text-[15.5px] leading-[1.65] text-[#c8c8c8]">
                {item.answer}
              </p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}
