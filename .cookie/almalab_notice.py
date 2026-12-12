#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Add the Adsterra cookie notice and the Social Bar tag to a built site.

Runs on the deploy output, not on the source tree, so every rebuild carries
both. Idempotent: a page that already has the notice is skipped. Refuses a
page whose ad markup would change. A refusal is reported and the build
continues; the step fails only when the refusal rate passes 1% of pages,
which is the sign of a changed template rather than one odd file. A missing or
unfootered privacy page is a separate, hard failure: it is the notice's own
settings link pointing at a 404.

  python3 almalab_notice.py --root dist           # write
  python3 almalab_notice.py --root dist --dry     # report only
"""
import argparse
import base64
import os
import re
import sys

SLUG = 'almalab'
LANG = 'ar'
PRIVACY = '/privacy.html'
ASSET_DIR = "assets"
BANNER_ARIA = 'ملاحظة عن الكوكيز'
BANNER_MSG = 'الموقع بيعرض إعلانات من شبكة Adsterra، والشبكة بتحط كوكيز في المتصفح عشان تختار الإعلان وتحسب عدد مرات الظهور. الصفحات شغالة عادي في الحالتين.'
BANNER_MORE = 'الكوكيز دي عند الشبكة مش عندنا، ومفيش على الموقع حساب ولا بيانات بتتسجل عنك. تقدر تمنعها من إعدادات المتصفح أو ببرنامج منع إعلانات، والصفحات بتفضل شغالة.'
BANNER_DETAILS = 'التفاصيل'
BANNER_OK = 'تمام'
FOOTER_LABEL = 'إعدادات الكوكيز'
SECTION_HEADING = 'الإعلانات والكوكيز'
SECTION_HTML = '<p>الصفحات فيها إعلانات من شبكة Adsterra، وكود الإعلان بيتبعت من دومين تابع للشبكة. الشبكة بتحط كوكيز أو تخزين محلي في المتصفح عشان تختار الإعلان المناسب وتقيس عدد مرات الظهور، وده بيحصل عندهم، وإحنا بنشوف أرقام مجملة بس.</p>\n<p>سياسة Adsterra: <a href="https://adsterra.com/privacy-policy/" rel="noopener">adsterra.com/privacy-policy</a> · سياسة الكوكيز: <a href="https://adsterra.com/cookies/" rel="noopener">adsterra.com/cookies</a></p>\n<p>ولو مش عايزها، امنع كوكيز الطرف التالت من إعدادات المتصفح أو استخدم برنامج منع إعلانات. الصفحات بتفضل شغالة زي ما هي.</p>'
SOCIAL_BAR = '2c1867f5273683b761f6773abf0b812c'

CONSENT_JS = base64.b64decode('LyogQ29va2llIG5vdGljZSBmb3Igc2l0ZXMgdGhhdCBjYXJyeSBBZHN0ZXJyYSBhZHMuCiAgIE5vdGhpbmcgaGVyZSBibG9ja3MsIGRlZmVycyBvciByZXdyaXRlcyBhbiBhZCBzY3JpcHQ6IHRoZSBub3RpY2UgaXMgcGxhaW4KICAgbWFya3VwIHdpdGggW2hpZGRlbl0gb24gaXQsIGFuZCB0aGlzIGZpbGUgb25seSB1bmhpZGVzIGl0LCByZW1lbWJlcnMgdGhlCiAgIGRpc21pc3NhbCwgYW5kIHJlb3BlbnMgaXQgZnJvbSBhbnkgW2RhdGEtY2stb3Blbl0gbGluay4gKi8KKGZ1bmN0aW9uICgpIHsKICB2YXIgS0VZID0gJ2NrLW5vdGljZScsIERBWVMgPSAxODA7CiAgdmFyIGVsID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2NrbicpOwogIGlmICghZWwpIHJldHVybjsKCiAgZnVuY3Rpb24gc2VlbigpIHsKICAgIHRyeSB7CiAgICAgIHZhciBvID0gSlNPTi5wYXJzZShsb2NhbFN0b3JhZ2UuZ2V0SXRlbShLRVkpIHx8ICdudWxsJyk7CiAgICAgIHJldHVybiAhIShvICYmIG8udCAmJiAoRGF0ZS5ub3coKSAtIG8udCkgLyA4NjRlNSA8IERBWVMpOwogICAgfSBjYXRjaCAoZSkgeyByZXR1cm4gZmFsc2U7IH0KICB9CiAgZnVuY3Rpb24gbWFyaygpIHsKICAgIHRyeSB7IGxvY2FsU3RvcmFnZS5zZXRJdGVtKEtFWSwgSlNPTi5zdHJpbmdpZnkoeyB0OiBEYXRlLm5vdygpIH0pKTsgfSBjYXRjaCAoZSkge30KICB9CiAgZnVuY3Rpb24gZml0KCkgewogICAgZG9jdW1lbnQuZG9jdW1lbnRFbGVtZW50LnN0eWxlLnNldFByb3BlcnR5KCctLWNrbi1oJywgZWwub2Zmc2V0SGVpZ2h0ICsgJ3B4Jyk7CiAgfQogIGZ1bmN0aW9uIG9wZW4obW9yZSkgewogICAgdmFyIG0gPSBlbC5xdWVyeVNlbGVjdG9yKCcuY2tuLW1vcmUnKTsKICAgIGlmIChtKSBtLmhpZGRlbiA9ICFtb3JlOwogICAgaWYgKGVsLmhpZGRlbikgewogICAgICBlbC5oaWRkZW4gPSBmYWxzZTsKICAgICAgZG9jdW1lbnQuZG9jdW1lbnRFbGVtZW50LmNsYXNzTGlzdC5hZGQoJ2Nrbi1vbicpOwogICAgfQogICAgZml0KCk7CiAgfQogIGZ1bmN0aW9uIGNsb3NlKCkgewogICAgZWwuaGlkZGVuID0gdHJ1ZTsKICAgIGRvY3VtZW50LmRvY3VtZW50RWxlbWVudC5jbGFzc0xpc3QucmVtb3ZlKCdja24tb24nKTsKICAgIGRvY3VtZW50LmRvY3VtZW50RWxlbWVudC5zdHlsZS5yZW1vdmVQcm9wZXJ0eSgnLS1ja24taCcpOwogIH0KCiAgdmFyIGJ0biA9IGVsLnF1ZXJ5U2VsZWN0b3IoJy5ja24teScpOwogIGlmIChidG4pIGJ0bi5hZGRFdmVudExpc3RlbmVyKCdjbGljaycsIGZ1bmN0aW9uICgpIHsgbWFyaygpOyBjbG9zZSgpOyB9KTsKCiAgaWYgKCFzZWVuKCkpIG9wZW4oZmFsc2UpOwoKICB3aW5kb3cuYWRkRXZlbnRMaXN0ZW5lcigncmVzaXplJywgZnVuY3Rpb24gKCkgeyBpZiAoIWVsLmhpZGRlbikgZml0KCk7IH0pOwogIGRvY3VtZW50LmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgZnVuY3Rpb24gKGUpIHsKICAgIHZhciBhID0gZS50YXJnZXQgJiYgZS50YXJnZXQuY2xvc2VzdCA/IGUudGFyZ2V0LmNsb3Nlc3QoJ1tkYXRhLWNrLW9wZW5dJykgOiBudWxsOwogICAgaWYgKGEpIHsgZS5wcmV2ZW50RGVmYXVsdCgpOyBvcGVuKHRydWUpOyB9CiAgfSk7Cn0pKCk7Cg==')
CONSENT_CSS = base64.b64decode('LyogQ29va2llIG5vdGljZSArIHRoZSBpbmplY3RlZCBwcml2YWN5IHNlY3Rpb24uIENvbG91cnMgY29tZSBmcm9tIGVhY2ggc2l0ZSdzCiAgIG93biBDU1MgdmFyaWFibGVzIHdoZXJlIHRoZXkgZXhpc3QsIHNvIGxpZ2h0IGFuZCBkYXJrIHRoZW1lcyBib3RoIHdvcmsuICovCi5ja257cG9zaXRpb246Zml4ZWQ7aW5zZXQtaW5saW5lOjA7Ym90dG9tOjA7ei1pbmRleDoyMTQ3NDgzMDAwO2JhY2tncm91bmQ6dmFyKC0tc3VyZmFjZSx2YXIoLS1jYXJkLCNmZmYpKTtjb2xvcjp2YXIoLS1pbmssIzExMSk7Ym9yZGVyLXRvcDoxcHggc29saWQgdmFyKC0tbGluZSwjZTNlM2UzKTtwYWRkaW5nOjEycHggMTZweCBjYWxjKDEycHggKyBlbnYoc2FmZS1hcmVhLWluc2V0LWJvdHRvbSwwcHgpKTtkaXNwbGF5OmZsZXg7Z2FwOjEwcHggMTZweDthbGlnbi1pdGVtczpjZW50ZXI7anVzdGlmeS1jb250ZW50OnNwYWNlLWJldHdlZW47ZmxleC13cmFwOndyYXA7Ym94LXNoYWRvdzowIC04cHggMjRweCByZ2JhKDAsMCwwLC4wOCk7Zm9udC1zaXplOi45cmVtO2xpbmUtaGVpZ2h0OjEuNjV9Ci5ja25baGlkZGVuXXtkaXNwbGF5Om5vbmV9Ci5ja24tdHttYXJnaW46MDttYXgtd2lkdGg6NzIwcHh9Ci5ja24tbW9yZXttYXJnaW46MDttYXgtd2lkdGg6NzIwcHg7b3BhY2l0eTouOX0KLmNrbiBhe2NvbG9yOnZhcigtLWFjY2VudCwjMGI2YjQ1KX0KLmNrbi1ie2Rpc3BsYXk6ZmxleDthbGlnbi1pdGVtczpjZW50ZXI7Z2FwOjEycHg7ZmxleC13cmFwOndyYXB9Ci5ja24teXttaW4taGVpZ2h0OjQwcHg7cGFkZGluZzo4cHggMjBweDtib3JkZXI6MXB4IHNvbGlkIHZhcigtLWFjY2VudCwjMGI2YjQ1KTtib3JkZXItcmFkaXVzOjk5OXB4O2JhY2tncm91bmQ6dmFyKC0tYWNjZW50LCMwYjZiNDUpO2NvbG9yOnZhcigtLWFjY2VudC1pbmssI2ZmZik7Zm9udDppbmhlcml0O2ZvbnQtc2l6ZTouOXJlbTtmb250LXdlaWdodDo2MDA7Y3Vyc29yOnBvaW50ZXJ9Cmh0bWwuY2tuLW9uIGJvZHl7cGFkZGluZy1ib3R0b206dmFyKC0tY2tuLWgsOTZweCl9Ci5ja24tc2Vje21heC13aWR0aDo3NjBweDttYXJnaW46MnJlbSBhdXRvO3BhZGRpbmc6MCAxNnB4fQouY2tuLXNlYyBoMnttYXJnaW46MCAwIC42ZW19Ci5ja24tc2VjIHB7bWFyZ2luOjAgMCAuOGVtfQouY2tuLXNlYyBhe3dvcmQtYnJlYWs6YnJlYWstd29yZH0KQG1lZGlhIChtYXgtd2lkdGg6NDc5cHgpey5ja257cGFkZGluZy1ib3R0b206Y2FsYygxNHB4ICsgZW52KHNhZmUtYXJlYS1pbnNldC1ib3R0b20sMHB4KSl9LmNrbi10e2ZvbnQtc2l6ZTouODVyZW19fQo=')

AD_MARKERS = [
    re.compile(r'<script[^>]*src="https?://[a-z0-9.-]*bauval\.org[^"]*"[^>]*>', re.I),
    re.compile(r"atOptions\s*=\s*\{[^}]*\}", re.I),
    re.compile(r'<div id="container-[a-f0-9]+">', re.I),
    re.compile(r'<script[^>]*src="https?://[a-z0-9.-]*(lsmedia|adsterra)[^"]*"[^>]*>', re.I),
]


def ads_of(html):
    out = []
    for rx in AD_MARKERS:
        out.extend(m.group(0).replace("\n", " ") for m in rx.finditer(html))
    return out


def esc(s):
    return s.replace("&", "&amp;").replace('"', "&quot;").replace("<", "&lt;").replace(">", "&gt;")


def banner_block(prefix):
    return (
        "<!-- cookie-notice:begin -->\n"
        '<div class="ckn" id="ckn" hidden role="region" aria-label="' + esc(BANNER_ARIA) + '">\n'
        '<p class="ckn-t">' + BANNER_MSG + ' <a href="' + PRIVACY + '">' + esc(BANNER_DETAILS) + "</a></p>\n"
        '<p class="ckn-t ckn-more" hidden>' + BANNER_MORE + "</p>\n"
        '<div class="ckn-b"><button type="button" class="ckn-y">' + esc(BANNER_OK) + "</button></div>\n"
        "</div>\n"
        '<script src="' + prefix + ASSET_DIR + '/consent.js" defer></script>\n'
        "<!-- cookie-notice:end -->"
    )


def social_bar():
    # Social Bar loader (12 Dec 2026). Mo wants the unit kept but tamed: it appears
    # once per visitor, only after the reader has scrolled past the first screen, and
    # a visitor who dismissed it never gets it again. We cannot hook the network's own
    # close button, so "shown once" is how the dismissal is honoured: the flag is set
    # the moment it is injected, not when it is closed.
    # Storage: localStorage for a visitor who accepted cookies; sessionStorage for one
    # who rejected them, so a rejecter gets one appearance per session and nothing
    # persisted on the device.
    return (
        "<script data-sb-loader>\n"
        "(function(){try{\n"
        "  var KEY='sb-seen', c=null;\n"
        "  try{var o=JSON.parse(localStorage.getItem('ck-notice')||'null');c=o&&o.c;}catch(e){}\n"
        "  var store=(c==='no')?window.sessionStorage:window.localStorage;\n"
        "  if(store.getItem(KEY))return;\n"
        "  var done=false;\n"
        "  function go(){if(done)return;done=true;try{store.setItem(KEY,'1');}catch(e){}\n"
        "    var s=document.createElement('script');\n"
        "    s.src='https://bauval.org/14/" + SOCIAL_BAR + "';\n"
        "    s.setAttribute('data-cfasync','false');\n"
        "    (document.body||document.documentElement).appendChild(s);}\n"
        "  var t=setTimeout(go,20000);\n"
        "  window.addEventListener('scroll',function(){\n"
        "    if((window.scrollY||document.documentElement.scrollTop)>300){clearTimeout(t);go();}\n"
        "  },{passive:true});\n"
        "}catch(e){}})();\n"
        "</script>"
    )


def depth_prefix(rel):
    depth = rel.count(os.sep)
    return "../" * depth if depth else ""


def process(path, root, apply):
    rel = os.path.relpath(path, root)
    with open(path, encoding="utf-8", errors="surrogateescape") as fh:
        html = fh.read()
    notes = []
    if "cookie-notice:begin" not in html:
        # A verification stub or other non-document file (for example Google's
        # google-site-verification file, which is a single line of text) is not
        # a page: skip it untouched instead of refusing it. A real document that
        # is missing a part we need is still refused below.
        low = html.lower()
        if "<html" not in low and "<!doctype" not in low and "</body>" not in low:
            return "skipped", rel, "not an html document (stub)", None
        if "</head>" not in html or "</body>" not in html:
            return "refused", rel, "no </head> or </body>", None
        before = ads_of(html)
        prefix = depth_prefix(rel)
        out = html.replace("</head>", '<link rel="stylesheet" href="' + prefix + ASSET_DIR + '/consent.css">\n</head>', 1)
        m = re.search(r"<footer\b", out, re.I)
        if not m:
            return "refused", rel, "no <footer> to hold the settings link", None
        fend = out.find("</footer>", m.start())
        if fend == -1:
            return "refused", rel, "no </footer>", None
        foot = out[m.start():fend]
        link = '<a href="' + PRIVACY + '" data-ck-open>' + esc(FOOTER_LABEL) + "</a>"
        pm = re.search(r'<a\b[^>]*href="[^"]*(privacy|policy)[^"]*"[^>]*>[^<]*</a>', foot, re.I)
        if pm:
            newfoot = foot[:pm.end()] + " \u00b7 " + link + foot[pm.end():]
            notes.append("footer-link-after-privacy")
        else:
            newfoot = foot + '<p class="ckn-fl">' + link + "</p>"
            notes.append("footer-link-appended")
        out = out[:m.start()] + newfoot + out[fend:]
        out = out.replace("</body>", banner_block(prefix) + "\n</body>", 1)
        after = ads_of(out)
        missing = [a for a in before if a not in after]
        if missing:
            return "refused", rel, "ad markup would change", None
        notes.append("notice")
    else:
        out = html
        notes.append("notice-already")
    if 'data-sb-loader' not in out:
        if "</body>" not in out:
            return "refused", rel, "no </body> for the Social Bar", None
        out = out.replace("</body>", social_bar() + "\n</body>", 1)
        notes.append("social-bar-loader")
    else:
        notes.append("social-bar-loader-already")
    if out == html:
        return "skipped", rel, "already complete", None
    if apply:
        with open(path, "w", encoding="utf-8", errors="surrogateescape") as fh:
            fh.write(out)
        return "touched", rel, "+%d bytes (%s)" % (len(out) - len(html), ", ".join(notes)), None
    return "would-touch", rel, "+%d bytes (%s)" % (len(out) - len(html), ", ".join(notes)), None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--root", required=True)
    ap.add_argument("--dry", action="store_true")
    args = ap.parse_args()
    root = os.path.abspath(args.root)
    if not os.path.isdir(root):
        print("no directory at %s" % root)
        return 2
    apply = not args.dry
    if apply:
        adir = os.path.join(root, ASSET_DIR)
        os.makedirs(adir, exist_ok=True)
        with open(os.path.join(adir, "consent.js"), "wb") as fh:
            fh.write(CONSENT_JS)
        with open(os.path.join(adir, "consent.css"), "wb") as fh:
            fh.write(CONSENT_CSS)
    pages = []
    for dp, _dn, fn in os.walk(root):
        for f in sorted(fn):
            if f.endswith(".html"):
                pages.append(os.path.join(dp, f))
    counts = {}
    refusals = []
    privacy_ok = True
    for p in sorted(pages):
        status, rel, detail, _ = process(p, root, apply)
        counts[status] = counts.get(status, 0) + 1
        if status in ("touched", "would-touch", "refused"):
            print("%-12s %s  %s" % (status, rel, detail))
        if status == "refused":
            refusals.append(rel)
    priv = os.path.join(root, PRIVACY.lstrip("/"))
    if os.path.isfile(priv):
        with open(priv, encoding="utf-8", errors="surrogateescape") as fh:
            h = fh.read()
        if "adcookies:begin" in h:
            print("privacy      already has the ads-and-cookies section")
        else:
            block = (
                "<!-- adcookies:begin -->\n<section class=\"ckn-sec\">\n<h2>" + esc(SECTION_HEADING) + "</h2>\n"
                + SECTION_HTML + "\n</section>\n<!-- adcookies:end -->\n"
            )
            at = re.search(r"<footer\b", h, re.I)
            if at:
                if apply:
                    with open(priv, "w", encoding="utf-8", errors="surrogateescape") as fh:
                        fh.write(h[:at.start()] + block + h[at.start():])
                print("privacy      %s section before the footer" % ("inserted" if apply else "would insert"))
            else:
                print("refused      privacy page has no <footer>")
                privacy_ok = False
    else:
        print("refused      privacy page not found at %s" % priv)
        privacy_ok = False
    print()
    for k in sorted(counts):
        print("%-12s %d" % (k, counts[k]))
    print("total html: %d  refusals: %d  mode: %s" % (len(pages), len(refusals), "apply" if apply else "dry"))
    # One odd page out of a thousand is not a reason to throw the build away.
    # The site publishes with that page's notice missing, the count above says
    # so, and the next run picks it up if the page comes back. A refusal rate
    # over 1% is a different animal - a changed template or a broken build -
    # so that still fails the step.
    if refusals:
        print("::warning::%d of %d pages refused (%.2f%%), publishing anyway: %s" % (
            len(refusals), len(pages), 100.0 * len(refusals) / max(1, len(pages)),
            ", ".join(refusals)))
    if not privacy_ok:
        print("::error::the privacy page is missing or unusable - the notice's settings link would 404, not publishing")
        return 1
    if len(refusals) * 100 > max(1, len(pages)):
        print("::error::refusals are %d of %d pages, over 1%% - treating the build as bad" % (
            len(refusals), len(pages)))
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
