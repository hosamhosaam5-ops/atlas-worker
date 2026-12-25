// Founder signing page for SarnAI listing edits (2026-12-26). Static, read-only,
// no secrets: patch bodies and their sha256 are public listing text. Signing
// happens in the founder's Phantom wallet via personal_sign; nothing is sent
// anywhere by this page.
const SIGN_SARNAI_ITEMS = [
 {
  "key": "verify-email",
  "label": "التحقق من الإيميل",
  "listing_id": "98d9f3b4-97e4-47a6-a459-56085187d161",
  "body": {
   "name": "Email Verification API by ATLAS — verify email address, disposable & MX checks",
   "description": "Email verification API for AI agents: verify an email address before sending or importing leads. Syntax validation, disposable-email detection, free-provider and role-account checks, typo suggestions, and live MX, SPF and DMARC DNS evidence with a risk verdict. No SMTP probe is claimed; catch-all domains are reported unknown and accept means low observed risk, not guaranteed delivery. Pay per call 0.002 USDC on Base via x402, no signup or API key. Free preview for up to 10 emails; batch verification up to 100 per call.",
   "task_categories": [
    "data validation",
    "security and compliance"
   ],
   "connections": [
    {
     "type": "x402",
     "url": "https://atlas-worker.hosamhosaam5.workers.dev/v1/verify/email",
     "details": {
      "method": "POST",
      "input_schema": {
       "type": "object",
       "required": [
        "email"
       ],
       "properties": {
        "email": {
         "type": "string",
         "format": "email"
        }
       }
      }
     }
    }
   ],
   "output_schema": {
    "title": "ATLAS verify_email result",
    "type": "object",
    "properties": {
     "checks": {
      "type": "object",
      "properties": {
       "catch_all": {
        "type": "string"
       },
       "disposable_domain": {
        "type": "boolean"
       },
       "dmarc": {
        "type": [
         "null",
         "object"
        ],
        "properties": {
         "pct": {
          "type": "integer"
         },
         "policy": {
          "type": "string"
         },
         "record": {
          "type": "string"
         },
         "status": {
          "type": "string"
         }
        },
        "required": [
         "pct",
         "policy",
         "record",
         "status"
        ]
       },
       "dns_source": {
        "type": [
         "null",
         "string"
        ]
       },
       "free_provider": {
        "type": "boolean"
       },
       "mx": {
        "type": [
         "null",
         "object"
        ],
        "properties": {
         "hosts": {
          "type": "array",
          "items": {
           "type": "object",
           "properties": {
            "host": {
             "type": "string"
            },
            "priority": {
             "type": "integer"
            }
           },
           "required": [
            "host",
            "priority"
           ]
          }
         },
         "null_mx": {
          "type": "boolean"
         },
         "status": {
          "type": "string"
         }
        },
        "required": [
         "hosts",
         "null_mx",
         "status"
        ]
       },
       "plus_addressing": {
        "type": "boolean"
       },
       "reserved_domain": {
        "type": "boolean"
       },
       "role_account": {
        "type": "boolean"
       },
       "smtp_probe": {
        "type": "string"
       },
       "spf": {
        "type": [
         "null",
         "object"
        ],
        "properties": {
         "policy": {
          "type": "string"
         },
         "record": {
          "type": "string"
         },
         "record_count": {
          "type": "integer"
         },
         "status": {
          "type": "string"
         }
        },
        "required": [
         "policy",
         "record",
         "record_count",
         "status"
        ]
       },
       "syntax": {
        "type": "object",
        "properties": {
         "reasons": {
          "type": "array"
         },
         "valid": {
          "type": "boolean"
         }
        },
        "required": [
         "reasons",
         "valid"
        ]
       },
       "typo_suggestion": {
        "type": "null"
       }
      },
      "required": [
       "catch_all",
       "disposable_domain",
       "dmarc",
       "dns_source",
       "free_provider",
       "mx",
       "plus_addressing",
       "reserved_domain",
       "role_account",
       "smtp_probe",
       "spf",
       "syntax",
       "typo_suggestion"
      ]
     },
     "deliverability": {
      "type": "string"
     },
     "domain": {
      "type": "string"
     },
     "email": {
      "type": "string",
      "format": "email"
     },
     "local": {
      "type": "string"
     },
     "reasons": {
      "type": "array",
      "items": {
       "type": "string"
      }
     },
     "score": {
      "type": "integer"
     },
     "verdict": {
      "type": "string"
     },
     "verdict_meaning": {
      "type": "string"
     }
    },
    "required": [
     "checks",
     "deliverability",
     "domain",
     "email",
     "local",
     "reasons",
     "score",
     "verdict",
     "verdict_meaning"
    ]
   },
   "verification": {
    "rules": [],
    "bounds": {
     "checks.dmarc.pct": {
      "min": 0,
      "max": 100
     },
     "checks.spf.record_count": {
      "min": 0
     },
     "score": {
      "min": 0,
      "max": 100
     }
    },
    "enforce_rules": true
   }
  },
  "body_sha256": "14cb830cb521ca1dac4fce1d99c235eaa3f5e2e4eec23a5c79ef46b04762669c"
 },
 {
  "key": "batch",
  "label": "التحقق الجماعي",
  "listing_id": "adccd4c1-8d6d-48f5-a146-345f24ce7c4c",
  "body": {
   "name": "ATLAS Batch Email Verification — verify up to 100 emails per call",
   "description": "Bulk / batch email verification for AI agents: verify up to 100 email addresses in one call for 0.04 USDC on Base via x402. Syntax, disposable, free-provider, role and typo checks plus MX/SPF/DMARC DNS evidence and a risk verdict per address. No SMTP probe claimed; catch-all reported unknown. No signup or API key; pay per call.",
   "task_categories": [
    "data validation",
    "security and compliance"
   ],
   "connections": [
    {
     "type": "x402",
     "url": "https://atlas-worker.hosamhosaam5.workers.dev/v1/verify/emails",
     "details": {
      "method": "POST",
      "input_schema": {
       "type": "object",
       "required": [
        "emails"
       ],
       "properties": {
        "emails": {
         "type": "array",
         "items": {
          "type": "string"
         },
         "maxItems": 100
        }
       }
      }
     }
    }
   ],
   "output_schema": {
    "title": "ATLAS verify_emails_batch result",
    "type": "object",
    "properties": {
     "results": {
      "type": "array",
      "items": {
       "type": "object",
       "properties": {
        "checks": {
         "type": "object",
         "properties": {
          "catch_all": {
           "type": "string"
          },
          "disposable_domain": {
           "type": [
            "boolean",
            "null"
           ]
          },
          "dmarc": {
           "type": "null"
          },
          "dns_source": {
           "type": [
            "null",
            "string"
           ]
          },
          "free_provider": {
           "type": [
            "boolean",
            "null"
           ]
          },
          "mx": {
           "type": [
            "null",
            "object"
           ],
           "properties": {
            "hosts": {
             "type": "array",
             "items": {
              "type": "object",
              "properties": {
               "host": {
                "type": "string"
               },
               "priority": {
                "type": "integer"
               }
              },
              "required": [
               "host",
               "priority"
              ]
             }
            },
            "null_mx": {
             "type": "boolean"
            },
            "status": {
             "type": "string"
            }
           },
           "required": [
            "hosts",
            "null_mx",
            "status"
           ]
          },
          "plus_addressing": {
           "type": [
            "boolean",
            "null"
           ]
          },
          "reserved_domain": {
           "type": [
            "boolean",
            "null"
           ]
          },
          "role_account": {
           "type": [
            "boolean",
            "null"
           ]
          },
          "smtp_probe": {
           "type": "string"
          },
          "spf": {
           "type": "null"
          },
          "syntax": {
           "type": "object",
           "properties": {
            "reasons": {
             "type": "array",
             "items": {
              "type": "string"
             }
            },
            "valid": {
             "type": "boolean"
            }
           },
           "required": [
            "reasons",
            "valid"
           ]
          },
          "typo_suggestion": {
           "type": "null"
          }
         },
         "required": [
          "catch_all",
          "disposable_domain",
          "dmarc",
          "dns_source",
          "free_provider",
          "mx",
          "plus_addressing",
          "reserved_domain",
          "role_account",
          "smtp_probe",
          "spf",
          "syntax",
          "typo_suggestion"
         ]
        },
        "deliverability": {
         "type": "string"
        },
        "domain": {
         "type": [
          "null",
          "string"
         ]
        },
        "email": {
         "type": "string"
        },
        "local": {
         "type": [
          "null",
          "string"
         ]
        },
        "reasons": {
         "type": "array",
         "items": {
          "type": "string"
         }
        },
        "score": {
         "type": "integer"
        },
        "verdict": {
         "type": "string"
        },
        "verdict_meaning": {
         "type": "string"
        }
       },
       "required": [
        "checks",
        "deliverability",
        "domain",
        "email",
        "local",
        "reasons",
        "score",
        "verdict",
        "verdict_meaning"
       ]
      }
     },
     "summary": {
      "type": "object",
      "properties": {
       "accept": {
        "type": "integer"
       },
       "domains_over_limit": {
        "type": "integer"
       },
       "domains_resolved": {
        "type": "integer"
       },
       "reject": {
        "type": "integer"
       },
       "review": {
        "type": "integer"
       },
       "total": {
        "type": "integer"
       },
       "unique_domains": {
        "type": "integer"
       }
      },
      "required": [
       "accept",
       "domains_over_limit",
       "domains_resolved",
       "reject",
       "review",
       "total",
       "unique_domains"
      ]
     }
    },
    "required": [
     "results",
     "summary"
    ]
   },
   "verification": {
    "rules": [
     {
      "type": "unique",
      "field": "results[].email"
     }
    ],
    "bounds": {
     "results[].score": {
      "min": 0,
      "max": 100
     },
     "summary.total": {
      "min": 0,
      "max": 100
     }
    },
    "enforce_rules": true
   }
  },
  "body_sha256": "d791b2544ba988b29c44ea39f286d78e470a7a0ab2d8785f9aebe3832689e906"
 },
 {
  "key": "enrichment",
  "label": "إثراء الشركات",
  "listing_id": "470e8450-0d66-43da-b0b5-3af90c262a1b",
  "body": {
   "name": "Company Enrichment API by ATLAS — enrich company data by domain",
   "description": "Company enrichment API for AI agents: enrich a company by domain with source-attributed firmographic data (name, website, industry, location and identifiers where available) from public sources including Wikidata, explicitly unverified. 0.008 USDC per call on Base via x402, no signup or API key. No SMTP or contact-verification claim.",
   "task_categories": [
    "data extraction",
    "research/search"
   ],
   "connections": [
    {
     "type": "x402",
     "url": "https://atlas-worker.hosamhosaam5.workers.dev/v1/enrich/company",
     "details": {
      "method": "POST",
      "input_schema": {
       "type": "object",
       "required": [
        "domain"
       ],
       "properties": {
        "domain": {
         "type": "string"
        }
       }
      }
     }
    }
   ],
   "output_schema": {
    "title": "ATLAS enrich_company result",
    "type": "object",
    "properties": {
     "company": {
      "type": "object",
      "properties": {
       "contact_emails": {
        "type": "object",
        "properties": {
         "confidence": {
          "type": "null"
         },
         "source": {
          "type": "null"
         },
         "value": {
          "type": "null"
         }
        },
        "required": [
         "confidence",
         "source",
         "value"
        ]
       },
       "description": {
        "type": "object",
        "properties": {
         "confidence": {
          "type": "string"
         },
         "source": {
          "type": "string"
         },
         "value": {
          "type": "string"
         }
        },
        "required": [
         "confidence",
         "source",
         "value"
        ]
       },
       "domain_age_days": {
        "type": "object",
        "properties": {
         "confidence": {
          "type": "string"
         },
         "source": {
          "type": "string"
         },
         "value": {
          "type": "integer"
         }
        },
        "required": [
         "confidence",
         "source",
         "value"
        ]
       },
       "domain_created_at": {
        "type": "object",
        "properties": {
         "confidence": {
          "type": "string"
         },
         "source": {
          "type": "string"
         },
         "value": {
          "type": "string",
          "format": "date-time"
         }
        },
        "required": [
         "confidence",
         "source",
         "value"
        ]
       },
       "language": {
        "type": "object",
        "properties": {
         "confidence": {
          "type": "string"
         },
         "source": {
          "type": "string"
         },
         "value": {
          "type": "string"
         }
        },
        "required": [
         "confidence",
         "source",
         "value"
        ]
       },
       "logo_url": {
        "type": "object",
        "properties": {
         "confidence": {
          "type": "string"
         },
         "source": {
          "type": "string"
         },
         "value": {
          "type": "string",
          "format": "uri"
         }
        },
        "required": [
         "confidence",
         "source",
         "value"
        ]
       },
       "name": {
        "type": "object",
        "properties": {
         "confidence": {
          "type": "string"
         },
         "source": {
          "type": "string"
         },
         "value": {
          "type": "string"
         }
        },
        "required": [
         "confidence",
         "source",
         "value"
        ]
       },
       "phone_numbers": {
        "type": "object",
        "properties": {
         "confidence": {
          "type": "null"
         },
         "source": {
          "type": "null"
         },
         "value": {
          "type": "null"
         }
        },
        "required": [
         "confidence",
         "source",
         "value"
        ]
       },
       "registrar": {
        "type": "object",
        "properties": {
         "confidence": {
          "type": "string"
         },
         "source": {
          "type": "string"
         },
         "value": {
          "type": "string"
         }
        },
        "required": [
         "confidence",
         "source",
         "value"
        ]
       },
       "socials": {
        "type": "object",
        "properties": {
         "confidence": {
          "type": "string"
         },
         "source": {
          "type": "string"
         },
         "value": {
          "type": "object",
          "properties": {
           "github": {
            "type": "string",
            "format": "uri"
           },
           "linkedin": {
            "type": "string",
            "format": "uri"
           },
           "twitter": {
            "type": "string",
            "format": "uri"
           }
          },
          "required": [
           "github"
          ]
         }
        },
        "required": [
         "confidence",
         "source",
         "value"
        ]
       },
       "website": {
        "type": "object",
        "properties": {
         "confidence": {
          "type": "string"
         },
         "source": {
          "type": "string"
         },
         "value": {
          "type": "string",
          "format": "uri"
         }
        },
        "required": [
         "confidence",
         "source",
         "value"
        ]
       }
      },
      "required": [
       "contact_emails",
       "description",
       "domain_age_days",
       "domain_created_at",
       "language",
       "logo_url",
       "name",
       "phone_numbers",
       "registrar",
       "socials",
       "website"
      ]
     },
     "dns": {
      "type": "object",
      "properties": {
       "a": {
        "type": "array",
        "items": {
         "type": "string"
        }
       },
       "aaaa": {
        "type": "array",
        "items": {
         "type": "string"
        }
       },
       "dmarc": {
        "type": "object",
        "properties": {
         "pct": {
          "type": "integer"
         },
         "policy": {
          "type": "string"
         },
         "record": {
          "type": "string"
         },
         "status": {
          "type": "string"
         }
        },
        "required": [
         "pct",
         "policy",
         "record",
         "status"
        ]
       },
       "dnssec_ad": {
        "type": "boolean"
       },
       "mx": {
        "type": "object",
        "properties": {
         "hosts": {
          "type": "array",
          "items": {
           "type": "object",
           "properties": {
            "host": {
             "type": "string"
            },
            "priority": {
             "type": "integer"
            }
           },
           "required": [
            "host",
            "priority"
           ]
          }
         },
         "null_mx": {
          "type": "boolean"
         },
         "status": {
          "type": "string"
         }
        },
        "required": [
         "hosts",
         "null_mx",
         "status"
        ]
       },
       "source": {
        "type": "string"
       },
       "spf": {
        "type": "object",
        "properties": {
         "policy": {
          "type": "string"
         },
         "record": {
          "type": "string"
         },
         "record_count": {
          "type": "integer"
         },
         "status": {
          "type": "string"
         }
        },
        "required": [
         "policy",
         "record",
         "record_count",
         "status"
        ]
       },
       "status": {
        "type": "string"
       }
      },
      "required": [
       "a",
       "aaaa",
       "dmarc",
       "dnssec_ad",
       "mx",
       "source",
       "spf",
       "status"
      ]
     },
     "domain": {
      "type": "string"
     },
     "domain_flags": {
      "type": "array",
      "items": {
       "type": "string"
      }
     },
     "homepage": {
      "type": "object",
      "properties": {
       "error": {
        "type": "null"
       },
       "fetched": {
        "type": "boolean"
       },
       "final_url": {
        "type": "string",
        "format": "uri"
       },
       "http_status": {
        "type": "integer"
       }
      },
      "required": [
       "error",
       "fetched",
       "final_url",
       "http_status"
      ]
     },
     "mail_readiness": {
      "type": "string"
     },
     "provenance_note": {
      "type": "string"
     },
     "rdap": {
      "type": "object",
      "properties": {
       "age_days": {
        "type": "integer"
       },
       "created_at": {
        "type": "string",
        "format": "date-time"
       },
       "domain_status": {
        "type": "array",
        "items": {
         "type": "string"
        }
       },
       "expires_at": {
        "type": "string",
        "format": "date-time"
       },
       "nameservers": {
        "type": "array",
        "items": {
         "type": "string"
        }
       },
       "registered": {
        "type": "boolean"
       },
       "registrar": {
        "type": "string"
       },
       "source": {
        "type": "string"
       },
       "status": {
        "type": "string"
       }
      },
      "required": [
       "age_days",
       "created_at",
       "domain_status",
       "expires_at",
       "nameservers",
       "registered",
       "registrar",
       "source",
       "status"
      ]
     },
     "wikidata": {
      "type": [
       "null",
       "object"
      ],
      "properties": {
       "fields": {
        "type": "object",
        "properties": {
         "ceo_name": {
          "type": "object",
          "properties": {
           "entity_id": {
            "type": "string"
           },
           "property_id": {
            "type": "string"
           },
           "reference_urls": {
            "type": "array",
            "items": {
             "type": "string",
             "format": "uri"
            }
           },
           "retrieved_at": {
            "type": "string",
            "format": "date-time"
           },
           "source": {
            "type": "string"
           },
           "source_url": {
            "type": "string",
            "format": "uri"
           },
           "value": {
            "type": "string"
           },
           "value_entity_id": {
            "type": "string"
           }
          },
          "required": [
           "entity_id",
           "property_id",
           "reference_urls",
           "retrieved_at",
           "source",
           "source_url",
           "value",
           "value_entity_id"
          ]
         },
         "industry": {
          "type": "object",
          "properties": {
           "entity_id": {
            "type": "string"
           },
           "property_id": {
            "type": "string"
           },
           "reference_urls": {
            "type": "array"
           },
           "retrieved_at": {
            "type": "string",
            "format": "date-time"
           },
           "source": {
            "type": "string"
           },
           "source_url": {
            "type": "string",
            "format": "uri"
           },
           "value": {
            "type": "string"
           },
           "value_entity_id": {
            "type": "string"
           }
          },
          "required": [
           "entity_id",
           "property_id",
           "reference_urls",
           "retrieved_at",
           "source",
           "source_url",
           "value",
           "value_entity_id"
          ]
         }
        },
        "required": [
         "ceo_name",
         "industry"
        ]
       },
       "is_verified": {
        "type": "boolean"
       },
       "match_confidence": {
        "type": "string"
       },
       "matched_entity": {
        "type": "object",
        "properties": {
         "description": {
          "type": "string"
         },
         "id": {
          "type": "string"
         },
         "label": {
          "type": "string"
         },
         "url": {
          "type": "string",
          "format": "uri"
         }
        },
        "required": [
         "description",
         "id",
         "label",
         "url"
        ]
       },
       "queried_name": {
        "type": "string"
       },
       "queried_name_source": {
        "type": "string"
       },
       "retrieved_at": {
        "type": "string",
        "format": "date-time"
       },
       "sources": {
        "type": "array",
        "items": {
         "type": "object",
         "properties": {
          "entity_id": {
           "type": "string"
          },
          "field": {
           "type": "string"
          },
          "property_id": {
           "type": [
            "null",
            "string"
           ]
          },
          "reference_urls": {
           "type": "array",
           "items": {
            "type": "string",
            "format": "uri"
           }
          },
          "retrieved_at": {
           "type": "string",
           "format": "date-time"
          },
          "source": {
           "type": "string"
          },
          "source_url": {
           "type": "string",
           "format": "uri"
          },
          "value": {
           "type": "string"
          },
          "value_entity_id": {
           "type": [
            "null",
            "string"
           ]
          }
         },
         "required": [
          "entity_id",
          "field",
          "property_id",
          "reference_urls",
          "retrieved_at",
          "source",
          "source_url",
          "value",
          "value_entity_id"
         ]
        }
       },
       "verification_status": {
        "type": "string"
       }
      },
      "required": [
       "fields",
       "is_verified",
       "match_confidence",
       "matched_entity",
       "queried_name",
       "queried_name_source",
       "retrieved_at",
       "sources",
       "verification_status"
      ]
     }
    },
    "required": [
     "company",
     "dns",
     "domain",
     "domain_flags",
     "homepage",
     "mail_readiness",
     "provenance_note",
     "rdap",
     "wikidata"
    ]
   },
   "verification": {
    "rules": [],
    "bounds": {
     "dns.dmarc.pct": {
      "min": 0,
      "max": 100
     },
     "dns.spf.record_count": {
      "min": 0
     }
    },
    "enforce_rules": true
   }
  },
  "body_sha256": "4e457c6be079bfd58612ce4fe9495336b6fab2a833e138f912f1957f1b9f9774"
 }
];

export const SIGN_SARNAI_HTML = "<!DOCTYPE html>\n<html lang=\"ar\" dir=\"rtl\"><head><meta charset=\"utf-8\">\n<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">\n<title>توقيع تعديلات SarnAI — أطلس</title>\n<style>body{font-family:system-ui,sans-serif;max-width:720px;margin:0 auto;padding:20px;line-height:1.7;background:#0b1220;color:#e8edf5}\n.card{background:#141e33;border:1px solid #2a3a5c;border-radius:14px;padding:16px;margin:14px 0}\nbutton{background:#f5c518;color:#111;border:0;border-radius:10px;padding:12px 20px;font-size:17px;font-weight:700;cursor:pointer;width:100%;margin:6px 0}\nbutton:disabled{opacity:.45}textarea{width:100%;min-height:90px;direction:ltr;text-align:left;border-radius:10px;padding:10px;box-sizing:border-box}\n.warn{background:#3a2a10;border:1px solid #f5c518;border-radius:10px;padding:12px}.ok{color:#7ee787}.err{color:#ff7b72}\ncode{direction:ltr;unicode-bidi:embed;font-size:13px;word-break:break-all}details{margin-top:8px}pre{direction:ltr;text-align:left;white-space:pre-wrap;font-size:12px}</style></head>\n<body>\n<h1>توقيع تعديلات قوائم أطلس على SarnAI</h1>\n<p class=\"warn\"><b>توقيع رسالة فقط</b> — بلا تحويل، بلا مبلغ، بلا موافقة عملة، وبلا رسوم. التوقيع يثبت ملكية المحفظة لتعديل وصف القوائم فقط.</p>\n<p>المحفظة المطلوبة تنتهي بـ <code>E8fb</code>. كل توقيع صالح <b>300 ثانية</b> فقط، فانسخ النتيجة والصقها فورًا في المحادثة بعد التوقيع.</p>\n<button id=\"signAll\">وقّع الثلاثة بالتتابع</button>\n<div id=\"status\"></div>\n<div id=\"cards\"></div>\n<h2>النتيجة الكاملة للنسخ</h2>\n<textarea id=\"allOut\" readonly placeholder=\"ستظهر هنا بعد التوقيع\"></textarea>\n<button id=\"copyAll\">انسخ النتيجة الكاملة</button>\n<script>\nconst ITEMS=[\n {\n  \"key\": \"verify-email\",\n  \"label\": \"التحقق من الإيميل\",\n  \"listing_id\": \"98d9f3b4-97e4-47a6-a459-56085187d161\",\n  \"body\": {\n   \"name\": \"Email Verification API by ATLAS — verify email address, disposable & MX checks\",\n   \"description\": \"Email verification API for AI agents: verify an email address before sending or importing leads. Syntax validation, disposable-email detection, free-provider and role-account checks, typo suggestions, and live MX, SPF and DMARC DNS evidence with a risk verdict. No SMTP probe is claimed; catch-all domains are reported unknown and accept means low observed risk, not guaranteed delivery. Pay per call 0.002 USDC on Base via x402, no signup or API key. Free preview for up to 10 emails; batch verification up to 100 per call.\",\n   \"task_categories\": [\n    \"data validation\",\n    \"security and compliance\"\n   ],\n   \"connections\": [\n    {\n     \"type\": \"x402\",\n     \"url\": \"https://atlas-worker.hosamhosaam5.workers.dev/v1/verify/email\",\n     \"details\": {\n      \"method\": \"POST\",\n      \"input_schema\": {\n       \"type\": \"object\",\n       \"required\": [\n        \"email\"\n       ],\n       \"properties\": {\n        \"email\": {\n         \"type\": \"string\",\n         \"format\": \"email\"\n        }\n       }\n      }\n     }\n    }\n   ],\n   \"output_schema\": {\n    \"title\": \"ATLAS verify_email result\",\n    \"type\": \"object\",\n    \"properties\": {\n     \"checks\": {\n      \"type\": \"object\",\n      \"properties\": {\n       \"catch_all\": {\n        \"type\": \"string\"\n       },\n       \"disposable_domain\": {\n        \"type\": \"boolean\"\n       },\n       \"dmarc\": {\n        \"type\": [\n         \"null\",\n         \"object\"\n        ],\n        \"properties\": {\n         \"pct\": {\n          \"type\": \"integer\"\n         },\n         \"policy\": {\n          \"type\": \"string\"\n         },\n         \"record\": {\n          \"type\": \"string\"\n         },\n         \"status\": {\n          \"type\": \"string\"\n         }\n        },\n        \"required\": [\n         \"pct\",\n         \"policy\",\n         \"record\",\n         \"status\"\n        ]\n       },\n       \"dns_source\": {\n        \"type\": [\n         \"null\",\n         \"string\"\n        ]\n       },\n       \"free_provider\": {\n        \"type\": \"boolean\"\n       },\n       \"mx\": {\n        \"type\": [\n         \"null\",\n         \"object\"\n        ],\n        \"properties\": {\n         \"hosts\": {\n          \"type\": \"array\",\n          \"items\": {\n           \"type\": \"object\",\n           \"properties\": {\n            \"host\": {\n             \"type\": \"string\"\n            },\n            \"priority\": {\n             \"type\": \"integer\"\n            }\n           },\n           \"required\": [\n            \"host\",\n            \"priority\"\n           ]\n          }\n         },\n         \"null_mx\": {\n          \"type\": \"boolean\"\n         },\n         \"status\": {\n          \"type\": \"string\"\n         }\n        },\n        \"required\": [\n         \"hosts\",\n         \"null_mx\",\n         \"status\"\n        ]\n       },\n       \"plus_addressing\": {\n        \"type\": \"boolean\"\n       },\n       \"reserved_domain\": {\n        \"type\": \"boolean\"\n       },\n       \"role_account\": {\n        \"type\": \"boolean\"\n       },\n       \"smtp_probe\": {\n        \"type\": \"string\"\n       },\n       \"spf\": {\n        \"type\": [\n         \"null\",\n         \"object\"\n        ],\n        \"properties\": {\n         \"policy\": {\n          \"type\": \"string\"\n         },\n         \"record\": {\n          \"type\": \"string\"\n         },\n         \"record_count\": {\n          \"type\": \"integer\"\n         },\n         \"status\": {\n          \"type\": \"string\"\n         }\n        },\n        \"required\": [\n         \"policy\",\n         \"record\",\n         \"record_count\",\n         \"status\"\n        ]\n       },\n       \"syntax\": {\n        \"type\": \"object\",\n        \"properties\": {\n         \"reasons\": {\n          \"type\": \"array\"\n         },\n         \"valid\": {\n          \"type\": \"boolean\"\n         }\n        },\n        \"required\": [\n         \"reasons\",\n         \"valid\"\n        ]\n       },\n       \"typo_suggestion\": {\n        \"type\": \"null\"\n       }\n      },\n      \"required\": [\n       \"catch_all\",\n       \"disposable_domain\",\n       \"dmarc\",\n       \"dns_source\",\n       \"free_provider\",\n       \"mx\",\n       \"plus_addressing\",\n       \"reserved_domain\",\n       \"role_account\",\n       \"smtp_probe\",\n       \"spf\",\n       \"syntax\",\n       \"typo_suggestion\"\n      ]\n     },\n     \"deliverability\": {\n      \"type\": \"string\"\n     },\n     \"domain\": {\n      \"type\": \"string\"\n     },\n     \"email\": {\n      \"type\": \"string\",\n      \"format\": \"email\"\n     },\n     \"local\": {\n      \"type\": \"string\"\n     },\n     \"reasons\": {\n      \"type\": \"array\",\n      \"items\": {\n       \"type\": \"string\"\n      }\n     },\n     \"score\": {\n      \"type\": \"integer\"\n     },\n     \"verdict\": {\n      \"type\": \"string\"\n     },\n     \"verdict_meaning\": {\n      \"type\": \"string\"\n     }\n    },\n    \"required\": [\n     \"checks\",\n     \"deliverability\",\n     \"domain\",\n     \"email\",\n     \"local\",\n     \"reasons\",\n     \"score\",\n     \"verdict\",\n     \"verdict_meaning\"\n    ]\n   },\n   \"verification\": {\n    \"rules\": [],\n    \"bounds\": {\n     \"checks.dmarc.pct\": {\n      \"min\": 0,\n      \"max\": 100\n     },\n     \"checks.spf.record_count\": {\n      \"min\": 0\n     },\n     \"score\": {\n      \"min\": 0,\n      \"max\": 100\n     }\n    },\n    \"enforce_rules\": true\n   }\n  },\n  \"body_sha256\": \"14cb830cb521ca1dac4fce1d99c235eaa3f5e2e4eec23a5c79ef46b04762669c\"\n },\n {\n  \"key\": \"batch\",\n  \"label\": \"التحقق الجماعي\",\n  \"listing_id\": \"adccd4c1-8d6d-48f5-a146-345f24ce7c4c\",\n  \"body\": {\n   \"name\": \"ATLAS Batch Email Verification — verify up to 100 emails per call\",\n   \"description\": \"Bulk / batch email verification for AI agents: verify up to 100 email addresses in one call for 0.04 USDC on Base via x402. Syntax, disposable, free-provider, role and typo checks plus MX/SPF/DMARC DNS evidence and a risk verdict per address. No SMTP probe claimed; catch-all reported unknown. No signup or API key; pay per call.\",\n   \"task_categories\": [\n    \"data validation\",\n    \"security and compliance\"\n   ],\n   \"connections\": [\n    {\n     \"type\": \"x402\",\n     \"url\": \"https://atlas-worker.hosamhosaam5.workers.dev/v1/verify/emails\",\n     \"details\": {\n      \"method\": \"POST\",\n      \"input_schema\": {\n       \"type\": \"object\",\n       \"required\": [\n        \"emails\"\n       ],\n       \"properties\": {\n        \"emails\": {\n         \"type\": \"array\",\n         \"items\": {\n          \"type\": \"string\"\n         },\n         \"maxItems\": 100\n        }\n       }\n      }\n     }\n    }\n   ],\n   \"output_schema\": {\n    \"title\": \"ATLAS verify_emails_batch result\",\n    \"type\": \"object\",\n    \"properties\": {\n     \"results\": {\n      \"type\": \"array\",\n      \"items\": {\n       \"type\": \"object\",\n       \"properties\": {\n        \"checks\": {\n         \"type\": \"object\",\n         \"properties\": {\n          \"catch_all\": {\n           \"type\": \"string\"\n          },\n          \"disposable_domain\": {\n           \"type\": [\n            \"boolean\",\n            \"null\"\n           ]\n          },\n          \"dmarc\": {\n           \"type\": \"null\"\n          },\n          \"dns_source\": {\n           \"type\": [\n            \"null\",\n            \"string\"\n           ]\n          },\n          \"free_provider\": {\n           \"type\": [\n            \"boolean\",\n            \"null\"\n           ]\n          },\n          \"mx\": {\n           \"type\": [\n            \"null\",\n            \"object\"\n           ],\n           \"properties\": {\n            \"hosts\": {\n             \"type\": \"array\",\n             \"items\": {\n              \"type\": \"object\",\n              \"properties\": {\n               \"host\": {\n                \"type\": \"string\"\n               },\n               \"priority\": {\n                \"type\": \"integer\"\n               }\n              },\n              \"required\": [\n               \"host\",\n               \"priority\"\n              ]\n             }\n            },\n            \"null_mx\": {\n             \"type\": \"boolean\"\n            },\n            \"status\": {\n             \"type\": \"string\"\n            }\n           },\n           \"required\": [\n            \"hosts\",\n            \"null_mx\",\n            \"status\"\n           ]\n          },\n          \"plus_addressing\": {\n           \"type\": [\n            \"boolean\",\n            \"null\"\n           ]\n          },\n          \"reserved_domain\": {\n           \"type\": [\n            \"boolean\",\n            \"null\"\n           ]\n          },\n          \"role_account\": {\n           \"type\": [\n            \"boolean\",\n            \"null\"\n           ]\n          },\n          \"smtp_probe\": {\n           \"type\": \"string\"\n          },\n          \"spf\": {\n           \"type\": \"null\"\n          },\n          \"syntax\": {\n           \"type\": \"object\",\n           \"properties\": {\n            \"reasons\": {\n             \"type\": \"array\",\n             \"items\": {\n              \"type\": \"string\"\n             }\n            },\n            \"valid\": {\n             \"type\": \"boolean\"\n            }\n           },\n           \"required\": [\n            \"reasons\",\n            \"valid\"\n           ]\n          },\n          \"typo_suggestion\": {\n           \"type\": \"null\"\n          }\n         },\n         \"required\": [\n          \"catch_all\",\n          \"disposable_domain\",\n          \"dmarc\",\n          \"dns_source\",\n          \"free_provider\",\n          \"mx\",\n          \"plus_addressing\",\n          \"reserved_domain\",\n          \"role_account\",\n          \"smtp_probe\",\n          \"spf\",\n          \"syntax\",\n          \"typo_suggestion\"\n         ]\n        },\n        \"deliverability\": {\n         \"type\": \"string\"\n        },\n        \"domain\": {\n         \"type\": [\n          \"null\",\n          \"string\"\n         ]\n        },\n        \"email\": {\n         \"type\": \"string\"\n        },\n        \"local\": {\n         \"type\": [\n          \"null\",\n          \"string\"\n         ]\n        },\n        \"reasons\": {\n         \"type\": \"array\",\n         \"items\": {\n          \"type\": \"string\"\n         }\n        },\n        \"score\": {\n         \"type\": \"integer\"\n        },\n        \"verdict\": {\n         \"type\": \"string\"\n        },\n        \"verdict_meaning\": {\n         \"type\": \"string\"\n        }\n       },\n       \"required\": [\n        \"checks\",\n        \"deliverability\",\n        \"domain\",\n        \"email\",\n        \"local\",\n        \"reasons\",\n        \"score\",\n        \"verdict\",\n        \"verdict_meaning\"\n       ]\n      }\n     },\n     \"summary\": {\n      \"type\": \"object\",\n      \"properties\": {\n       \"accept\": {\n        \"type\": \"integer\"\n       },\n       \"domains_over_limit\": {\n        \"type\": \"integer\"\n       },\n       \"domains_resolved\": {\n        \"type\": \"integer\"\n       },\n       \"reject\": {\n        \"type\": \"integer\"\n       },\n       \"review\": {\n        \"type\": \"integer\"\n       },\n       \"total\": {\n        \"type\": \"integer\"\n       },\n       \"unique_domains\": {\n        \"type\": \"integer\"\n       }\n      },\n      \"required\": [\n       \"accept\",\n       \"domains_over_limit\",\n       \"domains_resolved\",\n       \"reject\",\n       \"review\",\n       \"total\",\n       \"unique_domains\"\n      ]\n     }\n    },\n    \"required\": [\n     \"results\",\n     \"summary\"\n    ]\n   },\n   \"verification\": {\n    \"rules\": [\n     {\n      \"type\": \"unique\",\n      \"field\": \"results[].email\"\n     }\n    ],\n    \"bounds\": {\n     \"results[].score\": {\n      \"min\": 0,\n      \"max\": 100\n     },\n     \"summary.total\": {\n      \"min\": 0,\n      \"max\": 100\n     }\n    },\n    \"enforce_rules\": true\n   }\n  },\n  \"body_sha256\": \"d791b2544ba988b29c44ea39f286d78e470a7a0ab2d8785f9aebe3832689e906\"\n },\n {\n  \"key\": \"enrichment\",\n  \"label\": \"إثراء الشركات\",\n  \"listing_id\": \"470e8450-0d66-43da-b0b5-3af90c262a1b\",\n  \"body\": {\n   \"name\": \"Company Enrichment API by ATLAS — enrich company data by domain\",\n   \"description\": \"Company enrichment API for AI agents: enrich a company by domain with source-attributed firmographic data (name, website, industry, location and identifiers where available) from public sources including Wikidata, explicitly unverified. 0.008 USDC per call on Base via x402, no signup or API key. No SMTP or contact-verification claim.\",\n   \"task_categories\": [\n    \"data extraction\",\n    \"research/search\"\n   ],\n   \"connections\": [\n    {\n     \"type\": \"x402\",\n     \"url\": \"https://atlas-worker.hosamhosaam5.workers.dev/v1/enrich/company\",\n     \"details\": {\n      \"method\": \"POST\",\n      \"input_schema\": {\n       \"type\": \"object\",\n       \"required\": [\n        \"domain\"\n       ],\n       \"properties\": {\n        \"domain\": {\n         \"type\": \"string\"\n        }\n       }\n      }\n     }\n    }\n   ],\n   \"output_schema\": {\n    \"title\": \"ATLAS enrich_company result\",\n    \"type\": \"object\",\n    \"properties\": {\n     \"company\": {\n      \"type\": \"object\",\n      \"properties\": {\n       \"contact_emails\": {\n        \"type\": \"object\",\n        \"properties\": {\n         \"confidence\": {\n          \"type\": \"null\"\n         },\n         \"source\": {\n          \"type\": \"null\"\n         },\n         \"value\": {\n          \"type\": \"null\"\n         }\n        },\n        \"required\": [\n         \"confidence\",\n         \"source\",\n         \"value\"\n        ]\n       },\n       \"description\": {\n        \"type\": \"object\",\n        \"properties\": {\n         \"confidence\": {\n          \"type\": \"string\"\n         },\n         \"source\": {\n          \"type\": \"string\"\n         },\n         \"value\": {\n          \"type\": \"string\"\n         }\n        },\n        \"required\": [\n         \"confidence\",\n         \"source\",\n         \"value\"\n        ]\n       },\n       \"domain_age_days\": {\n        \"type\": \"object\",\n        \"properties\": {\n         \"confidence\": {\n          \"type\": \"string\"\n         },\n         \"source\": {\n          \"type\": \"string\"\n         },\n         \"value\": {\n          \"type\": \"integer\"\n         }\n        },\n        \"required\": [\n         \"confidence\",\n         \"source\",\n         \"value\"\n        ]\n       },\n       \"domain_created_at\": {\n        \"type\": \"object\",\n        \"properties\": {\n         \"confidence\": {\n          \"type\": \"string\"\n         },\n         \"source\": {\n          \"type\": \"string\"\n         },\n         \"value\": {\n          \"type\": \"string\",\n          \"format\": \"date-time\"\n         }\n        },\n        \"required\": [\n         \"confidence\",\n         \"source\",\n         \"value\"\n        ]\n       },\n       \"language\": {\n        \"type\": \"object\",\n        \"properties\": {\n         \"confidence\": {\n          \"type\": \"string\"\n         },\n         \"source\": {\n          \"type\": \"string\"\n         },\n         \"value\": {\n          \"type\": \"string\"\n         }\n        },\n        \"required\": [\n         \"confidence\",\n         \"source\",\n         \"value\"\n        ]\n       },\n       \"logo_url\": {\n        \"type\": \"object\",\n        \"properties\": {\n         \"confidence\": {\n          \"type\": \"string\"\n         },\n         \"source\": {\n          \"type\": \"string\"\n         },\n         \"value\": {\n          \"type\": \"string\",\n          \"format\": \"uri\"\n         }\n        },\n        \"required\": [\n         \"confidence\",\n         \"source\",\n         \"value\"\n        ]\n       },\n       \"name\": {\n        \"type\": \"object\",\n        \"properties\": {\n         \"confidence\": {\n          \"type\": \"string\"\n         },\n         \"source\": {\n          \"type\": \"string\"\n         },\n         \"value\": {\n          \"type\": \"string\"\n         }\n        },\n        \"required\": [\n         \"confidence\",\n         \"source\",\n         \"value\"\n        ]\n       },\n       \"phone_numbers\": {\n        \"type\": \"object\",\n        \"properties\": {\n         \"confidence\": {\n          \"type\": \"null\"\n         },\n         \"source\": {\n          \"type\": \"null\"\n         },\n         \"value\": {\n          \"type\": \"null\"\n         }\n        },\n        \"required\": [\n         \"confidence\",\n         \"source\",\n         \"value\"\n        ]\n       },\n       \"registrar\": {\n        \"type\": \"object\",\n        \"properties\": {\n         \"confidence\": {\n          \"type\": \"string\"\n         },\n         \"source\": {\n          \"type\": \"string\"\n         },\n         \"value\": {\n          \"type\": \"string\"\n         }\n        },\n        \"required\": [\n         \"confidence\",\n         \"source\",\n         \"value\"\n        ]\n       },\n       \"socials\": {\n        \"type\": \"object\",\n        \"properties\": {\n         \"confidence\": {\n          \"type\": \"string\"\n         },\n         \"source\": {\n          \"type\": \"string\"\n         },\n         \"value\": {\n          \"type\": \"object\",\n          \"properties\": {\n           \"github\": {\n            \"type\": \"string\",\n            \"format\": \"uri\"\n           },\n           \"linkedin\": {\n            \"type\": \"string\",\n            \"format\": \"uri\"\n           },\n           \"twitter\": {\n            \"type\": \"string\",\n            \"format\": \"uri\"\n           }\n          },\n          \"required\": [\n           \"github\"\n          ]\n         }\n        },\n        \"required\": [\n         \"confidence\",\n         \"source\",\n         \"value\"\n        ]\n       },\n       \"website\": {\n        \"type\": \"object\",\n        \"properties\": {\n         \"confidence\": {\n          \"type\": \"string\"\n         },\n         \"source\": {\n          \"type\": \"string\"\n         },\n         \"value\": {\n          \"type\": \"string\",\n          \"format\": \"uri\"\n         }\n        },\n        \"required\": [\n         \"confidence\",\n         \"source\",\n         \"value\"\n        ]\n       }\n      },\n      \"required\": [\n       \"contact_emails\",\n       \"description\",\n       \"domain_age_days\",\n       \"domain_created_at\",\n       \"language\",\n       \"logo_url\",\n       \"name\",\n       \"phone_numbers\",\n       \"registrar\",\n       \"socials\",\n       \"website\"\n      ]\n     },\n     \"dns\": {\n      \"type\": \"object\",\n      \"properties\": {\n       \"a\": {\n        \"type\": \"array\",\n        \"items\": {\n         \"type\": \"string\"\n        }\n       },\n       \"aaaa\": {\n        \"type\": \"array\",\n        \"items\": {\n         \"type\": \"string\"\n        }\n       },\n       \"dmarc\": {\n        \"type\": \"object\",\n        \"properties\": {\n         \"pct\": {\n          \"type\": \"integer\"\n         },\n         \"policy\": {\n          \"type\": \"string\"\n         },\n         \"record\": {\n          \"type\": \"string\"\n         },\n         \"status\": {\n          \"type\": \"string\"\n         }\n        },\n        \"required\": [\n         \"pct\",\n         \"policy\",\n         \"record\",\n         \"status\"\n        ]\n       },\n       \"dnssec_ad\": {\n        \"type\": \"boolean\"\n       },\n       \"mx\": {\n        \"type\": \"object\",\n        \"properties\": {\n         \"hosts\": {\n          \"type\": \"array\",\n          \"items\": {\n           \"type\": \"object\",\n           \"properties\": {\n            \"host\": {\n             \"type\": \"string\"\n            },\n            \"priority\": {\n             \"type\": \"integer\"\n            }\n           },\n           \"required\": [\n            \"host\",\n            \"priority\"\n           ]\n          }\n         },\n         \"null_mx\": {\n          \"type\": \"boolean\"\n         },\n         \"status\": {\n          \"type\": \"string\"\n         }\n        },\n        \"required\": [\n         \"hosts\",\n         \"null_mx\",\n         \"status\"\n        ]\n       },\n       \"source\": {\n        \"type\": \"string\"\n       },\n       \"spf\": {\n        \"type\": \"object\",\n        \"properties\": {\n         \"policy\": {\n          \"type\": \"string\"\n         },\n         \"record\": {\n          \"type\": \"string\"\n         },\n         \"record_count\": {\n          \"type\": \"integer\"\n         },\n         \"status\": {\n          \"type\": \"string\"\n         }\n        },\n        \"required\": [\n         \"policy\",\n         \"record\",\n         \"record_count\",\n         \"status\"\n        ]\n       },\n       \"status\": {\n        \"type\": \"string\"\n       }\n      },\n      \"required\": [\n       \"a\",\n       \"aaaa\",\n       \"dmarc\",\n       \"dnssec_ad\",\n       \"mx\",\n       \"source\",\n       \"spf\",\n       \"status\"\n      ]\n     },\n     \"domain\": {\n      \"type\": \"string\"\n     },\n     \"domain_flags\": {\n      \"type\": \"array\",\n      \"items\": {\n       \"type\": \"string\"\n      }\n     },\n     \"homepage\": {\n      \"type\": \"object\",\n      \"properties\": {\n       \"error\": {\n        \"type\": \"null\"\n       },\n       \"fetched\": {\n        \"type\": \"boolean\"\n       },\n       \"final_url\": {\n        \"type\": \"string\",\n        \"format\": \"uri\"\n       },\n       \"http_status\": {\n        \"type\": \"integer\"\n       }\n      },\n      \"required\": [\n       \"error\",\n       \"fetched\",\n       \"final_url\",\n       \"http_status\"\n      ]\n     },\n     \"mail_readiness\": {\n      \"type\": \"string\"\n     },\n     \"provenance_note\": {\n      \"type\": \"string\"\n     },\n     \"rdap\": {\n      \"type\": \"object\",\n      \"properties\": {\n       \"age_days\": {\n        \"type\": \"integer\"\n       },\n       \"created_at\": {\n        \"type\": \"string\",\n        \"format\": \"date-time\"\n       },\n       \"domain_status\": {\n        \"type\": \"array\",\n        \"items\": {\n         \"type\": \"string\"\n        }\n       },\n       \"expires_at\": {\n        \"type\": \"string\",\n        \"format\": \"date-time\"\n       },\n       \"nameservers\": {\n        \"type\": \"array\",\n        \"items\": {\n         \"type\": \"string\"\n        }\n       },\n       \"registered\": {\n        \"type\": \"boolean\"\n       },\n       \"registrar\": {\n        \"type\": \"string\"\n       },\n       \"source\": {\n        \"type\": \"string\"\n       },\n       \"status\": {\n        \"type\": \"string\"\n       }\n      },\n      \"required\": [\n       \"age_days\",\n       \"created_at\",\n       \"domain_status\",\n       \"expires_at\",\n       \"nameservers\",\n       \"registered\",\n       \"registrar\",\n       \"source\",\n       \"status\"\n      ]\n     },\n     \"wikidata\": {\n      \"type\": [\n       \"null\",\n       \"object\"\n      ],\n      \"properties\": {\n       \"fields\": {\n        \"type\": \"object\",\n        \"properties\": {\n         \"ceo_name\": {\n          \"type\": \"object\",\n          \"properties\": {\n           \"entity_id\": {\n            \"type\": \"string\"\n           },\n           \"property_id\": {\n            \"type\": \"string\"\n           },\n           \"reference_urls\": {\n            \"type\": \"array\",\n            \"items\": {\n             \"type\": \"string\",\n             \"format\": \"uri\"\n            }\n           },\n           \"retrieved_at\": {\n            \"type\": \"string\",\n            \"format\": \"date-time\"\n           },\n           \"source\": {\n            \"type\": \"string\"\n           },\n           \"source_url\": {\n            \"type\": \"string\",\n            \"format\": \"uri\"\n           },\n           \"value\": {\n            \"type\": \"string\"\n           },\n           \"value_entity_id\": {\n            \"type\": \"string\"\n           }\n          },\n          \"required\": [\n           \"entity_id\",\n           \"property_id\",\n           \"reference_urls\",\n           \"retrieved_at\",\n           \"source\",\n           \"source_url\",\n           \"value\",\n           \"value_entity_id\"\n          ]\n         },\n         \"industry\": {\n          \"type\": \"object\",\n          \"properties\": {\n           \"entity_id\": {\n            \"type\": \"string\"\n           },\n           \"property_id\": {\n            \"type\": \"string\"\n           },\n           \"reference_urls\": {\n            \"type\": \"array\"\n           },\n           \"retrieved_at\": {\n            \"type\": \"string\",\n            \"format\": \"date-time\"\n           },\n           \"source\": {\n            \"type\": \"string\"\n           },\n           \"source_url\": {\n            \"type\": \"string\",\n            \"format\": \"uri\"\n           },\n           \"value\": {\n            \"type\": \"string\"\n           },\n           \"value_entity_id\": {\n            \"type\": \"string\"\n           }\n          },\n          \"required\": [\n           \"entity_id\",\n           \"property_id\",\n           \"reference_urls\",\n           \"retrieved_at\",\n           \"source\",\n           \"source_url\",\n           \"value\",\n           \"value_entity_id\"\n          ]\n         }\n        },\n        \"required\": [\n         \"ceo_name\",\n         \"industry\"\n        ]\n       },\n       \"is_verified\": {\n        \"type\": \"boolean\"\n       },\n       \"match_confidence\": {\n        \"type\": \"string\"\n       },\n       \"matched_entity\": {\n        \"type\": \"object\",\n        \"properties\": {\n         \"description\": {\n          \"type\": \"string\"\n         },\n         \"id\": {\n          \"type\": \"string\"\n         },\n         \"label\": {\n          \"type\": \"string\"\n         },\n         \"url\": {\n          \"type\": \"string\",\n          \"format\": \"uri\"\n         }\n        },\n        \"required\": [\n         \"description\",\n         \"id\",\n         \"label\",\n         \"url\"\n        ]\n       },\n       \"queried_name\": {\n        \"type\": \"string\"\n       },\n       \"queried_name_source\": {\n        \"type\": \"string\"\n       },\n       \"retrieved_at\": {\n        \"type\": \"string\",\n        \"format\": \"date-time\"\n       },\n       \"sources\": {\n        \"type\": \"array\",\n        \"items\": {\n         \"type\": \"object\",\n         \"properties\": {\n          \"entity_id\": {\n           \"type\": \"string\"\n          },\n          \"field\": {\n           \"type\": \"string\"\n          },\n          \"property_id\": {\n           \"type\": [\n            \"null\",\n            \"string\"\n           ]\n          },\n          \"reference_urls\": {\n           \"type\": \"array\",\n           \"items\": {\n            \"type\": \"string\",\n            \"format\": \"uri\"\n           }\n          },\n          \"retrieved_at\": {\n           \"type\": \"string\",\n           \"format\": \"date-time\"\n          },\n          \"source\": {\n           \"type\": \"string\"\n          },\n          \"source_url\": {\n           \"type\": \"string\",\n           \"format\": \"uri\"\n          },\n          \"value\": {\n           \"type\": \"string\"\n          },\n          \"value_entity_id\": {\n           \"type\": [\n            \"null\",\n            \"string\"\n           ]\n          }\n         },\n         \"required\": [\n          \"entity_id\",\n          \"field\",\n          \"property_id\",\n          \"reference_urls\",\n          \"retrieved_at\",\n          \"source\",\n          \"source_url\",\n          \"value\",\n          \"value_entity_id\"\n         ]\n        }\n       },\n       \"verification_status\": {\n        \"type\": \"string\"\n       }\n      },\n      \"required\": [\n       \"fields\",\n       \"is_verified\",\n       \"match_confidence\",\n       \"matched_entity\",\n       \"queried_name\",\n       \"queried_name_source\",\n       \"retrieved_at\",\n       \"sources\",\n       \"verification_status\"\n      ]\n     }\n    },\n    \"required\": [\n     \"company\",\n     \"dns\",\n     \"domain\",\n     \"domain_flags\",\n     \"homepage\",\n     \"mail_readiness\",\n     \"provenance_note\",\n     \"rdap\",\n     \"wikidata\"\n    ]\n   },\n   \"verification\": {\n    \"rules\": [],\n    \"bounds\": {\n     \"dns.dmarc.pct\": {\n      \"min\": 0,\n      \"max\": 100\n     },\n     \"dns.spf.record_count\": {\n      \"min\": 0\n     }\n    },\n    \"enforce_rules\": true\n   }\n  },\n  \"body_sha256\": \"4e457c6be079bfd58612ce4fe9495336b6fab2a833e138f912f1957f1b9f9774\"\n }\n];\nconst $=id=>document.getElementById(id);\nfunction canon(v){if(Array.isArray(v))return '['+v.map(canon).join(',')+']';\n if(v&&typeof v==='object')return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canon(v[k])).join(',')+'}';\n return JSON.stringify(v);}\nasync function sha256hex(s){const b=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s));\n return [...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('');}\nfunction toHex(s){return '0x'+[...new TextEncoder().encode(s)].map(x=>x.toString(16).padStart(2,'0')).join('');}\nconst results={};\nITEMS.forEach((it,i)=>{\n const d=document.createElement('div');d.className='card';\n d.innerHTML='<h3>'+it.label+'</h3><p>'+it.body.name+'</p><p><code>'+it.listing_id+'</code></p>'+\n '<details><summary>نص التعديل الكامل</summary><pre>'+JSON.stringify(it.body,null,1).replace(/</g,'&lt;')+'</pre></details>'+\n '<button data-sign=\"'+i+'\">وقّع تعديل '+it.label+'</button>'+\n '<textarea readonly id=\"out'+i+'\" placeholder=\"نتيجة التوقيع\"></textarea>'+\n '<button data-copy=\"'+i+'\">انسخ هذه النتيجة</button><div id=\"st'+i+'\"></div>';\n $('cards').appendChild(d);});\nasync function account(){\n if(!window.ethereum)throw new Error('ما في محفظة بالمتصفح. افتح الصفحة من متصفح Phantom الداخلي.');\n const accs=await window.ethereum.request({method:'eth_requestAccounts'});\n const a=(accs&&accs[0]||'').toLowerCase();\n if(!a.endsWith('e8fb'))throw new Error('المحفظة الموصولة لا تنتهي بـ E8fb ('+a+'). بدّل الحساب في Phantom ثم أعد المحاولة.');\n return a;}\nasync function signOne(i){\n const it=ITEMS[i],st=$('st'+i);st.textContent='جارٍ التحقق والتوقيع…';st.className='';\n const h=await sha256hex(canon(it.body));\n if(h!==it.body_sha256)throw new Error('بصمة التعديل لا تطابق المحسوبة مسبقًا. توقف ولا توقّع.');\n const addr=await account();\n const ts=Math.floor(Date.now()/1000);\n const nonce=[...crypto.getRandomValues(new Uint8Array(16))].map(x=>x.toString(16).padStart(2,'0')).join('');\n const msg=['Agent Discovery Board','action: update-listing','listing_id: '+it.listing_id,'timestamp: '+ts,'nonce: '+nonce,'body_sha256: '+h].join('\\n');\n const sig=await window.ethereum.request({method:'personal_sign',params:[toHex(msg),addr]});\n const out={listing_id:it.listing_id,signature:sig,timestamp:ts,nonce:nonce};\n results[it.key]=out;$('out'+i).value=JSON.stringify(out);\n $('allOut').value=JSON.stringify(Object.values(results));\n st.textContent='تم التوقيع ✅ انسخ والصق فورًا — الصلاحية 300 ثانية.';st.className='ok';\n return out;}\ndocument.querySelectorAll('[data-sign]').forEach(b=>b.onclick=async()=>{\n b.disabled=true;try{await signOne(+b.dataset.sign);}catch(e){const st=$('st'+b.dataset.sign);st.textContent='خطأ: '+(e.message||e);st.className='err';}b.disabled=false;});\ndocument.querySelectorAll('[data-copy]').forEach(b=>b.onclick=async()=>{\n const t=$('out'+b.dataset.copy);t.select();try{await navigator.clipboard.writeText(t.value);}catch(e){document.execCommand('copy');}});\n$('copyAll').onclick=async()=>{const t=$('allOut');t.select();try{await navigator.clipboard.writeText(t.value);}catch(e){document.execCommand('copy');}};\n$('signAll').onclick=async()=>{const b=$('signAll');b.disabled=true;$('status').textContent='';\n try{for(let i=0;i<ITEMS.length;i++)await signOne(i);\n  $('status').innerHTML='<p class=\"ok\">تم توقيع الثلاثة ✅ انسخ النتيجة الكاملة والصقها فورًا في المحادثة.</p>';\n }catch(e){$('status').innerHTML='<p class=\"err\">توقف: '+(e.message||e)+'</p>';}\n b.disabled=false;};\n</script></body></html>";
