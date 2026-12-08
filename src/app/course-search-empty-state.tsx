import { Search } from "lucide-react";

export default function CourseSearchEmptyState({ searchQuery }: { searchQuery: string }) {
  const rawPhone = (process.env.NEXT_PUBLIC_WHATSAPP_NUMBER || "2349014008284").replace(/\D/g, "");
  const whatsappNumber = rawPhone && rawPhone !== "2340000000000" ? rawPhone : "2349014008284";
  const queryText = searchQuery.trim();
  const message = encodeURIComponent(
    queryText
      ? `Hi NounStudyHub, I searched for "${queryText}" but could not find the course.`
      : "Hi NounStudyHub, I could not find the course I searched for.",
  );
  const whatsappUrl = `https://wa.me/${whatsappNumber}?text=${message}`;

  return (
    <div className="empty-state course-search-empty-state">
      <span className="course-search-empty-icon" aria-hidden="true"><Search size={20} /></span>
      <h3>No courses found</h3>
      <p className="course-search-empty-subtitle">Try a different course code or title.</p>
      <div className="mt-5 flex justify-center w-full">
        <a className="course-search-help inline-flex !w-fit shrink-0 items-center justify-center gap-2 h-10 px-[18px] rounded-full bg-white border border-[#dfe9e2] text-[14px] font-semibold leading-none text-[#132019] whitespace-nowrap shadow-xs hover:border-[#0f8d5d] transition" href={whatsappUrl} target="_blank" rel="noopener noreferrer">
          <svg className="w-[18px] h-[18px] shrink-0 text-[#25D366]" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.198-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.372-.025-.521-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51l-.57-.01c-.198 0-.52.074-.792.372s-1.04 1.016-1.04 2.479 1.065 2.875 1.213 3.074c.149.198 2.095 3.2 5.076 4.487.709.306 1.262.489 1.694.626.712.226 1.36.194 1.872.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 0 1-5.031-1.378l-.361-.214-3.741.982.999-3.648-.235-.374a9.86 9.86 0 0 1-1.511-5.26c.002-5.45 4.436-9.884 9.888-9.884 2.64.001 5.122 1.03 6.988 2.898a9.825 9.825 0 0 1 2.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0 0 12.05 0C5.495 0 .16 5.335.157 11.892c-.001 2.096.547 4.142 1.588 5.946L0 24l6.335-1.662a11.882 11.882 0 0 0 5.705 1.454h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 0 0-3.48-8.411" />
          </svg>
          <span>Need help?</span>
        </a>
      </div>
    </div>
  );
}
