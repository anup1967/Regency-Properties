/* =====================================================================
   SITE SETTINGS — Regency Properties
   This is the only file you need to edit for offers and contact details.
   Both pages (index.html and pay.html) read everything from here.
   ===================================================================== */
window.SITE = {

  /* ---- Course offer (Professional Realtors Hub) ---- */
  course: "3 Days Orientation + 2 Bonus Chapters",
  mrp: 4999,                              // regular price in ₹ (sample: replace)
  price: 1999,                            // offer price in ₹ (sample: replace)
  offerEnds: "2026-12-31T23:59:00+05:30", // fixed offer deadline in IST (sample: replace)
  checkoutUrl: "https://tagmango.com",    // TagMango checkout link (replace)

  /* ---- WhatsApp ---- */
  whatsappChat: "919820908585",           // number used by every "consultation" button
  whatsappConsultMsg: "Hello Regency Properties, I would like to arrange a consultation about a property requirement.",
  whatsappCourseMsg: "Hello, I would like to enquire about the property consultant training course.",
  whatsappPayMsg: "Hello, I have a question about the property consultancy programme before enrolling.",
  whatsappGroup: "https://chat.whatsapp.com/GabgJUj1xPT3qFjJ7PFgKe",

  /* ---- Contact ---- */
  phones: ["+91 98209 08585", "+91 93260 69546"],
  email: "regencypropertiesulwe@gmail.com",
  address: "Shop No. 01, Ravechi Jyot, Plot No. 6, Sector 20, Ulwe, Navi Mumbai 410 206",

  /* ---- Social and web ---- */
  youtube: "https://www.youtube.com/@regencyproperties7021",
  website: "https://regencyproperties.in",

  /* ---- YouTube videos on the main page: [video ID, title, topic, the question it answers] ---- */
  videos: [
    ["Tag-L68Uxvw", "Residential vs commercial property: which gives better ROI?", "Investment", "Should my money go into a flat or a shop?"],
    ["TP0warBseEE", "Inside the heavy deposit property rental scam and reality", "Rentals", "Is a heavy deposit rental safe?"],
    ["7d6b-SBmOgY", "CIDCO 12.5% scheme explained: Navi Mumbai properties", "CIDCO schemes", "What is the CIDCO 12.5% scheme?"]
  ],

  /* ---- Quick-intent buttons in the hero open WhatsApp with these messages ---- */
  intents: {
    buy:    "Hello Regency Properties, I am looking to buy a property in Navi Mumbai.",
    sell:   "Hello Regency Properties, I would like to sell my property.",
    rent:   "Hello Regency Properties, I am looking for a property on rent (or want to let mine out).",
    invest: "Hello Regency Properties, I would like advice on a property investment."
  }
};
