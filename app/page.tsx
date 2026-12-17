import { ProductSearch } from "@/components/product-search";

const categories = [
  ["الإلكترونيات", "هواتف، حواسيب، وأجهزة", "⌁"],
  ["المنزل والمطبخ", "أثاث وأدوات منزلية", "⌂"],
  ["الأغذية والمشروبات", "احتياجاتك اليومية", "◉"],
  ["الجمال والعناية", "عناية شخصية وعطور", "✳"],
  ["الأزياء", "ملابس وأحذية وإكسسوارات", "◇"],
  ["السيارات", "قطع وإكسسوارات", "↗"],
  ["الأطفال", "مستلزمات وألعاب", "♡"],
  ["الرياضة", "معدات ولياقة", "⚑"],
];

export default function HomePage() {
  return (
    <main>
      <header className="topbar"><a className="brand" href="/">قارن<span>.</span></a><nav><a href="#categories">التصنيفات</a><a href="#how">كيف يعمل؟</a><a href="#about">عن قارن</a></nav><a className="login" href="#search">ابدأ المقارنة</a></header>
      <section className="hero">
        <div className="hero-copy">
          <div className="eyebrow"><span/> التسوق الأذكى يبدأ من هنا</div>
          <h1>لا تشتري قبل أن<br/><em>تقارن السعر.</em></h1>
          <p>نبحث لك عن المنتج نفسه في المتاجر الإلكترونية، ونعرض الأسعار جنباً إلى جنب لتختار بثقة وتوفّر أكثر.</p>
          <ProductSearch/>
          <div className="trust"><span>✓ مقارنة واضحة</span><span>✓ روابط مباشرة للمتاجر</span><span>✓ متابعة تغيّر الأسعار</span></div>
        </div>
        <div className="hero-art" aria-label="تصميم توضيحي لمقارنة الأسعار">
          <div className="orbit orbit-one"/><div className="orbit orbit-two"/>
          <div className="price-card main-card"><div className="mini-label">مقارنة الأسعار في مكان واحد</div><div className="product-shape">◈</div><strong>منتجك القادم</strong><small>ابحث وقارن قبل الشراء</small><div className="price-line"><b>—</b><span>ر.س</span></div><div className="store-lines"><i/><i/><i/></div></div>
          <div className="float-tag tag-a">قارن بين المتاجر <b>بسهولة</b></div><div className="float-tag tag-b">تابع تغيّر السعر <b>واختر الأفضل</b></div><div className="spark">✦</div>
        </div>
      </section>
      <section className="stats"><div><b>كل الفئات</b><span>من التقنية إلى احتياجات المنزل</span></div><div><b>سعر واحد؟ لا!</b><span>شاهد خيارات متعددة للمنتج</span></div><div><b>قرار أوضح</b><span>قارن ثم انتقل للمتجر</span></div></section>
      <section className="categories section" id="categories">
        <div className="section-heading"><div><div className="eyebrow">اكتشف ما تبحث عنه</div><h2>تسوّق حسب <em>التصنيف</em></h2></div><p>منصة واحدة لمقارنة أسعار مختلف المنتجات.</p></div>
        <div className="category-grid">{categories.map(([name, desc, icon])=><a className="category" href="#search" key={name}><span className="category-icon">{icon}</span><strong>{name}</strong><small>{desc}</small><span className="arrow">↙</span></a>)}</div>
      </section>
      <section className="how section" id="how"><div className="eyebrow">بكل بساطة</div><h2>ثلاث خطوات لشراء <em>أذكى</em></h2><div className="steps"><article><b>01</b><h3>ابحث عن المنتج</h3><p>اكتب اسم المنتج أو الماركة أو الباركود للعثور عليه.</p></article><article><b>02</b><h3>قارن الأسعار</h3><p>شاهد عروض المتاجر وتفاصيل المنتج وتاريخ تحديث السعر.</p></article><article><b>03</b><h3>اختر متجرك</h3><p>انتقل إلى المتجر مباشرة وأكمل عملية الشراء.</p></article></div></section>
      <footer id="about"><a className="brand" href="/">قارن<span>.</span></a><p>قرار شراء أفضل يبدأ بمعلومة أوضح.</p><small>© {new Date().getFullYear()} قارن. جميع الحقوق محفوظة.</small></footer>
    </main>
  );
}
