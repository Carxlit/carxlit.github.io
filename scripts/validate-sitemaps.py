import sys, xml.etree.ElementTree as ET, datetime, pathlib
now=datetime.datetime.now(datetime.timezone.utc)
root_dir=pathlib.Path(sys.argv[1] if len(sys.argv)>1 else "site")
for fn,max_urls in [("sitemap.xml",50000),("news-sitemap.xml",1000)]:
    path=root_dir/fn
    root=ET.parse(path).getroot()
    ns="{http://www.sitemaps.org/schemas/sitemap/0.9}"
    urls=root.findall(f"{ns}url")
    assert 0 < len(urls) <= max_urls, (fn,len(urls))
    for u in urls:
        loc=u.findtext(f"{ns}loc") or ""
        assert loc.startswith("https://puntociegoglobal.pages.dev/"), loc
        for tag in ("lastmod",):
            v=u.findtext(f"{ns}{tag}")
            if v:
                dt=datetime.datetime.fromisoformat(v.replace("Z","+00:00"))
                assert dt <= now, (fn,v)
    print(fn,"OK",len(urls),"URLs")
