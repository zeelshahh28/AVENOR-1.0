
/* data/free-api-library.js

   Free, public APIs for a "free API library" website. This data was written
   with AI (Claude, by Anthropic) for CSCI 1170 Assignment 2, and each API was
   checked against its own website in October 2026.

   An API (application programming interface) is a way for one program to ask
   another program for data. You won't need to use any of these APIs in this
   assignment. Your site is a library of them, so people can browse, search
   and build a shortlist of the ones they would like to try.

   Each item has the same properties as the other data files (id, name,
   category, description, price, image and alt), plus a link to the API's
   documentation. Every price is 0, because these APIs are free, so the bag
   works as a shortlist and a quantity of 1 is all anyone needs. You can
   change the descriptions, and add or remove APIs, as long as every item
   keeps the same properties. The image names are suggestions: find or make
   an image for each item, save it in your images folder, and update the alt
   text to describe the image you used.

   AVENOR NOTE:
   A price of 0 represents free access or an available free tier.
   Some APIs require registration, API keys or have usage restrictions.
*/

const items = [

    // CYBERSECURITY

    {
        id: "a01",
        name: "VirusTotal",
        category: "cybersecurity",
        description: "Analyse suspicious files, URLs, IP addresses and domains using multiple antivirus engines and threat intelligence sources. Free public API requires registration and an API key. Limited to 500 requests per day and 4 requests per minute. Public API use is restricted to non-commercial purposes.",
        price: 0,
        image: "images/virustotal.png",
        alt: "VirusTotal logo representing malware and threat analysis",
        link: "https://docs.virustotal.com/"
    },

    {
        id: "a02",
        name: "AbuseIPDB",
        category: "cybersecurity",
        description: "Check IP addresses for reported malicious activity such as hacking attempts, spam and suspicious connections. A free individual account and API key are required. Free accounts have daily request limits.",
        price: 0,
        image: "images/abuseipdb.png",
        alt: "AbuseIPDB logo representing malicious IP address detection",
        link: "https://docs.abuseipdb.com/"
    },

    {
        id: "a03",
        name: "URLhaus",
        category: "cybersecurity",
        description: "Discover and investigate URLs associated with malware distribution. The community API is available free under fair-use principles. An Auth-Key is required for API access. Commercial users may require an enhanced subscription.",
        price: 0,
        image: "images/urlhaus.png",
        alt: "URLhaus malware URL database and threat intelligence visual",
        link: "https://urlhaus.abuse.ch/api/"
    },


    // NETWORKING

    {
        id: "a04",
        name: "Shodan",
        category: "networking",
        description: "Discover internet-connected devices, exposed services and publicly accessible network infrastructure. A free Shodan account and API key are required. API functionality and access are limited on free accounts.",
        price: 0,
        image: "images/shodan.png",
        alt: "Shodan internet-connected device discovery visualization",
        link: "https://developer.shodan.io/api"
    },

    {
        id: "a05",
        name: "RIPEstat",
        category: "networking",
        description: "Explore internet infrastructure data, IP addresses, Autonomous System Numbers, network routing and registration information. Its public Data API provides access to network information. Commercial use may require permission.",
        price: 0,
        image: "images/ripestat.png",
        alt: "RIPEstat network infrastructure and internet routing visualization",
        link: "https://stat.ripe.net/docs/data-api/"
    },

    {
        id: "a06",
        name: "Google Public DNS",
        category: "networking",
        description: "Use Google's public DNS service to perform domain name lookups through DNS over HTTPS. It provides a free DNS resolution service that supports encrypted DNS queries.",
        price: 0,
        image: "images/google-dns.png",
        alt: "Google Public DNS and encrypted domain name resolution visualization",
        link: "https://developers.google.com/speed/public-dns/docs/doh"
    },


    // CLOUD SECURITY

    {
        id: "a07",
        name: "Cloudflare",
        category: "cloud-security",
        description: "Manage cloud infrastructure, DNS records, security settings and web traffic through Cloudflare's API. API access requires account authentication and an API token. Available functionality depends on account permissions and subscription plan.",
        price: 0,
        image: "images/cloudflare.png",
        alt: "Cloudflare cloud infrastructure and web security visualization",
        link: "https://developers.cloudflare.com/api/"
    }

];
