package com.pricehawk.service.email;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.*;
import org.springframework.stereotype.Service;
import org.springframework.web.client.HttpStatusCodeException;
import org.springframework.web.client.RestOperations;

import java.math.BigDecimal;
import java.util.HashMap;
import java.util.Map;

@Service
public class ResendEmailService implements EmailService {

    private static final Logger log = LoggerFactory.getLogger(ResendEmailService.class);
    private static final String RESEND_API_URL = "https://api.resend.com/emails";

    private final String apiKey;
    private final String fromEmail;
    private final RestOperations restTemplate;

    public ResendEmailService(
            @Value("${resend.api.key:}") String apiKey,
            @Value("${resend.from.email:PriceHawk <onboarding@resend.dev>}") String fromEmail,
            RestOperations restTemplate) {
        this.apiKey = apiKey != null ? apiKey.trim() : "";
        this.fromEmail = (fromEmail != null && !fromEmail.isBlank()) ? fromEmail.trim()
                : "PriceHawk <onboarding@resend.dev>";
        this.restTemplate = restTemplate;
    }

    @Override
    public void sendPriceDropAlert(String recipientEmail, String productTitle, BigDecimal oldPrice,
            BigDecimal newPrice, String productUrl) {
        if (recipientEmail == null || recipientEmail.isBlank()) {
            log.warn("Recipient email is blank. Skipping Resend email.");
            return;
        }
        if (apiKey.isEmpty()) {
            log.info("Resend API key is not configured. Skipping email to: {}", recipientEmail);
            return;
        }

        String subject = EmailTemplateBuilder.buildSubject(productTitle, oldPrice, newPrice);
        String htmlBody = EmailTemplateBuilder.buildPriceDropHtml(productTitle, oldPrice, newPrice, productUrl);

        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.APPLICATION_JSON);
        headers.setBearerAuth(apiKey);

        Map<String, Object> payload = new HashMap<>();
        payload.put("from", fromEmail);
        payload.put("to", new String[] { recipientEmail.trim() });
        payload.put("subject", subject);
        payload.put("html", htmlBody);

        HttpEntity<Map<String, Object>> request = new HttpEntity<>(payload, headers);

        try {
            ResponseEntity<String> response = restTemplate.exchange(
                    RESEND_API_URL,
                    HttpMethod.POST,
                    request,
                    String.class);
            log.info("Price drop alert email sent successfully via Resend to {}: HTTP {}", recipientEmail,
                    response.getStatusCode());
        } catch (HttpStatusCodeException e) {
            log.error("Resend API error sending email to {}: HTTP {} - {}",
                    recipientEmail, e.getStatusCode(), e.getResponseBodyAsString());
        } catch (Exception e) {
            log.error("Failed to send price drop alert email to {} via Resend: {}", recipientEmail, e.getMessage());
        }
    }
}
