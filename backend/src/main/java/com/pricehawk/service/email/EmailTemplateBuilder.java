package com.pricehawk.service.email;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.text.NumberFormat;
import java.util.Locale;

/**
 * Builds email-client-compatible, professional HTML and subject lines for PriceHawk alerts.
 */
public final class EmailTemplateBuilder {

    private static final Locale INDIA_LOCALE = Locale.forLanguageTag("en-IN");

    private EmailTemplateBuilder() {
    }

    public static String buildSubject(String productTitle, BigDecimal oldPrice, BigDecimal newPrice) {
        String safeTitle = productTitle != null && !productTitle.isBlank() ? productTitle.trim() : "Tracked Product";
        String shortTitle = safeTitle.length() > 65 ? safeTitle.substring(0, 62) + "..." : safeTitle;
        String formattedNew = formatInr(newPrice);

        Integer discountPct = computeDiscountPercent(oldPrice, newPrice);
        if (discountPct != null && discountPct > 0) {
            return String.format("Price Drop: %s is now ₹%s (%d%% off)", shortTitle, formattedNew, discountPct);
        }
        return String.format("Price Drop: %s is now ₹%s", shortTitle, formattedNew);
    }

    public static String buildPriceDropHtml(String productTitle, BigDecimal oldPrice,
                                            BigDecimal newPrice, String productUrl) {
        String safeTitle = escapeHtml(productTitle != null && !productTitle.isBlank() ? productTitle.trim() : "Tracked Product");
        String safeUrl = escapeHtml(productUrl != null && !productUrl.isBlank() ? productUrl.trim() : "#");
        String storeName = detectStoreName(productUrl);
        String ctaLabel = storeName != null ? "View Deal on " + storeName : "View Product Deal";

        String formattedNew = formatInr(newPrice);
        String formattedOld = oldPrice != null ? formatInr(oldPrice) : null;

        BigDecimal savings = (oldPrice != null && newPrice != null && oldPrice.compareTo(newPrice) > 0)
                ? oldPrice.subtract(newPrice)
                : null;
        Integer discountPct = computeDiscountPercent(oldPrice, newPrice);

        String storeBadgeHtml = buildStoreBadge(storeName);

        String previousPriceCell = formattedOld != null
                ? "<td style='vertical-align:top;padding:0 16px 0 0;'>" +
                "<div style='font-size:11px;font-weight:600;color:#64748b;text-transform:uppercase;letter-spacing:0.6px;margin-bottom:6px;'>Previous</div>" +
                "<div style='font-size:16px;font-weight:600;color:#94a3b8;text-decoration:line-through;line-height:1.4;'>₹" + formattedOld + "</div>" +
                "</td>"
                : "";

        String savingsCell = (savings != null && discountPct != null && discountPct > 0)
                ? "<td align='right' style='vertical-align:middle;'>" +
                "<span style='display:inline-block;background-color:#ecfdf5;color:#047857;border:1px solid #a7f3d0;font-size:12px;font-weight:700;padding:6px 12px;border-radius:8px;white-space:nowrap;'>" +
                "Save ₹" + formatInr(savings) + " (" + discountPct + "% OFF)" +
                "</span>" +
                "</td>"
                : "";

        return "<!DOCTYPE html>" +
                "<html lang='en'><head><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1.0'></head>" +
                "<body style='margin:0;padding:0;background-color:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,\"Segoe UI\",Roboto,Helvetica,Arial,sans-serif;color:#0f172a;'>" +
                "<table role='presentation' width='100%' cellpadding='0' cellspacing='0' style='background-color:#f1f5f9;padding:36px 16px;'>" +
                "<tr><td align='center'>" +

                // Main Card
                "<table role='presentation' width='100%' cellpadding='0' cellspacing='0' style='max-width:560px;background-color:#ffffff;border:1px solid #e2e8f0;border-top:4px solid #4f46e5;border-radius:12px;overflow:hidden;box-shadow:0 4px 12px rgba(15,23,42,0.05);'>" +

                // Header Row
                "<tr><td style='padding:22px 28px;border-bottom:1px solid #f1f5f9;'>" +
                "<table role='presentation' width='100%' cellpadding='0' cellspacing='0'><tr>" +
                "<td style='vertical-align:middle;'>" +
                "<table role='presentation' cellpadding='0' cellspacing='0'><tr>" +
                "<td style='background-color:#4f46e5;color:#ffffff;font-size:13px;font-weight:800;width:28px;height:28px;text-align:center;line-height:28px;border-radius:7px;letter-spacing:-0.4px;'>PH</td>" +
                "<td style='padding-left:10px;font-size:18px;font-weight:800;color:#0f172a;letter-spacing:-0.3px;'>Price<span style='color:#4f46e5;'>Hawk</span></td>" +
                "</tr></table>" +
                "</td>" +
                "<td align='right' style='vertical-align:middle;'>" +
                "<span style='display:inline-block;background-color:#eef2ff;color:#4338ca;border:1px solid #c7d2fe;font-size:11px;font-weight:700;padding:4px 10px;border-radius:9999px;letter-spacing:0.5px;'>PRICE DROP ALERT</span>" +
                "</td>" +
                "</tr></table>" +
                "</td></tr>" +

                // Body Content
                "<tr><td style='padding:28px;'>" +
                "<p style='margin:0 0 16px;font-size:14px;color:#475569;line-height:1.5;'>Good news — an item on your watchlist just dropped in price.</p>" +

                // Store + Product Title
                (storeBadgeHtml.isEmpty() ? "" : "<div style='margin:0 0 10px;'>" + storeBadgeHtml + "</div>") +
                "<h1 style='margin:0 0 22px;font-size:18px;font-weight:700;color:#0f172a;line-height:1.45;'>" + safeTitle + "</h1>" +

                // Price Summary Panel
                "<table role='presentation' width='100%' cellpadding='0' cellspacing='0' style='background-color:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;margin-bottom:24px;'>" +
                "<tr><td style='padding:18px 20px;'>" +
                "<table role='presentation' width='100%' cellpadding='0' cellspacing='0'><tr>" +
                "<td style='vertical-align:top;padding:0 20px 0 0;'>" +
                "<div style='font-size:11px;font-weight:600;color:#64748b;text-transform:uppercase;letter-spacing:0.6px;margin-bottom:4px;'>New Price</div>" +
                "<div style='font-size:28px;font-weight:800;color:#059669;letter-spacing:-0.6px;line-height:1.15;'>₹" + formattedNew + "</div>" +
                "</td>" +
                previousPriceCell +
                savingsCell +
                "</tr></table>" +
                "</td></tr>" +
                "</table>" +

                // CTA Button
                "<table role='presentation' cellpadding='0' cellspacing='0' style='margin-bottom:20px;'><tr><td>" +
                "<a href='" + safeUrl + "' target='_blank' rel='noopener noreferrer' style='display:inline-block;background-color:#4f46e5;color:#ffffff;text-decoration:none;font-weight:600;font-size:14px;padding:13px 26px;border-radius:8px;letter-spacing:0.1px;'>" +
                ctaLabel + " &rarr;" +
                "</a>" +
                "</td></tr></table>" +

                "<p style='margin:0;font-size:12px;color:#64748b;line-height:1.5;'>Store prices can change quickly. Please verify the final price on the store page before checkout.</p>" +
                "</td></tr>" +

                // Footer
                "<tr><td style='padding:18px 28px;background-color:#f8fafc;border-top:1px solid #e2e8f0;'>" +
                "<p style='margin:0 0 4px;font-size:12px;font-weight:600;color:#334155;'>PriceHawk &bull; Automated Price Tracking</p>" +
                "<p style='margin:0;font-size:11px;color:#64748b;line-height:1.5;'>You received this email because price alerts are enabled for this product in your PriceHawk extension.</p>" +
                "</td></tr>" +

                "</table>" +

                "</td></tr></table>" +
                "</body></html>";
    }

    private static String buildStoreBadge(String storeName) {
        if (storeName == null) {
            return "";
        }
        if ("Amazon".equals(storeName)) {
            return "<span style='display:inline-block;background-color:#fffbeb;color:#b45309;border:1px solid #fde68a;font-size:11px;font-weight:700;padding:3px 9px;border-radius:6px;letter-spacing:0.3px;'>Amazon.in</span>";
        }
        if ("Flipkart".equals(storeName)) {
            return "<span style='display:inline-block;background-color:#eff6ff;color:#1d4ed8;border:1px solid #bfdbfe;font-size:11px;font-weight:700;padding:3px 9px;border-radius:6px;letter-spacing:0.3px;'>Flipkart</span>";
        }
        return "<span style='display:inline-block;background-color:#f1f5f9;color:#334155;border:1px solid #cbd5e1;font-size:11px;font-weight:700;padding:3px 9px;border-radius:6px;'>" + escapeHtml(storeName) + "</span>";
    }

    static String formatInr(BigDecimal amount) {
        if (amount == null) {
            return "0";
        }
        NumberFormat nf = NumberFormat.getNumberInstance(INDIA_LOCALE);
        BigDecimal stripped = amount.stripTrailingZeros();
        if (stripped.scale() <= 0) {
            nf.setMaximumFractionDigits(0);
            nf.setMinimumFractionDigits(0);
        } else {
            nf.setMinimumFractionDigits(2);
            nf.setMaximumFractionDigits(2);
        }
        return nf.format(amount);
    }

    static Integer computeDiscountPercent(BigDecimal oldPrice, BigDecimal newPrice) {
        if (oldPrice == null || newPrice == null || oldPrice.compareTo(BigDecimal.ZERO) <= 0
                || oldPrice.compareTo(newPrice) <= 0) {
            return null;
        }
        BigDecimal diff = oldPrice.subtract(newPrice);
        return diff.multiply(BigDecimal.valueOf(100))
                .divide(oldPrice, 0, RoundingMode.HALF_UP)
                .intValue();
    }

    private static String detectStoreName(String url) {
        if (url == null) return null;
        String lower = url.toLowerCase(Locale.ROOT);
        if (lower.contains("amazon.")) return "Amazon";
        if (lower.contains("flipkart.")) return "Flipkart";
        return null;
    }

    private static String escapeHtml(String input) {
        if (input == null) return "";
        return input
                .replace("&", "&amp;")
                .replace("<", "&lt;")
                .replace(">", "&gt;")
                .replace("\"", "&quot;")
                .replace("'", "&#39;");
    }
}
