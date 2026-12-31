package com.pricehawk.service.email;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Primary;
import org.springframework.http.*;
import org.springframework.stereotype.Service;
import org.springframework.web.client.HttpStatusCodeException;
import org.springframework.web.client.RestOperations;

import java.math.BigDecimal;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

@Service
@Primary
public class BrevoEmailService implements EmailService {

    private static final Logger log = LoggerFactory.getLogger(BrevoEmailService.class);
    private static final String BREVO_API_URL = "https://api.brevo.com/v3/smtp/email";

    private final String apiKey;
    private final String senderEmail;
    private final String senderName;
    private final RestOperations restTemplate;
    private final EmailService fallbackResendService;

    public BrevoEmailService(
            @Value("${brevo.api.key:}") String apiKey,
            @Value("${brevo.sender.email:ronakg036@gmail.com}") String senderEmail,
            @Value("${brevo.sender.name:PriceHawk}") String senderName,
            RestOperations restTemplate,
            EmailService fallbackResendService) {
        this.apiKey = apiKey != null ? apiKey.trim() : "";
        this.senderEmail = (senderEmail != null && !senderEmail.isBlank()) ? senderEmail.trim() : "ronakg036@gmail.com";
        this.senderName = (senderName != null && !senderName.isBlank()) ? senderName.trim() : "PriceHawk";
        this.restTemplate = restTemplate;
        this.fallbackResendService = fallbackResendService;
    }

    @Override
    public void sendPriceDropAlert(String recipientEmail, String productTitle, BigDecimal oldPrice,
                                   BigDecimal newPrice, String productUrl) {
        if (recipientEmail == null || recipientEmail.isBlank()) {
            log.warn("Recipient email is blank. Skipping price drop alert email.");
            return;
        }

        if (apiKey.isEmpty()) {
            if (fallbackResendService != null) {
                log.info("Brevo API key not configured; delegating to Resend email service.");
                fallbackResendService.sendPriceDropAlert(recipientEmail, productTitle, oldPrice, newPrice, productUrl);
                return;
            }
            log.info("No email service configured. Skipping price drop alert email to: {}", recipientEmail);
            return;
        }

        String subject = EmailTemplateBuilder.buildSubject(productTitle, oldPrice, newPrice);
        String htmlBody = EmailTemplateBuilder.buildPriceDropHtml(productTitle, oldPrice, newPrice, productUrl);
        boolean sent = sendEmail(recipientEmail.trim(), subject, htmlBody);

        if (!sent && fallbackResendService != null) {
            log.warn("Brevo email delivery failed for {}. Attempting fallback via Resend.", recipientEmail);
            fallbackResendService.sendPriceDropAlert(recipientEmail, productTitle, oldPrice, newPrice, productUrl);
        }
    }

    public boolean sendEmail(String recipientEmail, String subject, String htmlBody) {
        if (apiKey.isEmpty()) {
            log.info("Brevo API key is not configured. Skipping email to: {}", recipientEmail);
            return false;
        }

        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.APPLICATION_JSON);
        headers.set("api-key", apiKey);
        headers.setAccept(List.of(MediaType.APPLICATION_JSON));

        Map<String, Object> payload = new HashMap<>();
        payload.put("sender", Map.of("name", senderName, "email", senderEmail));
        payload.put("to", List.of(Map.of("email", recipientEmail)));
        payload.put("subject", subject);
        payload.put("htmlContent", htmlBody);

        HttpEntity<Map<String, Object>> request = new HttpEntity<>(payload, headers);

        try {
            ResponseEntity<String> response = restTemplate.exchange(
                    BREVO_API_URL,
                    HttpMethod.POST,
                    request,
                    String.class
            );
            log.info("Price drop alert email sent successfully via Brevo to {}: HTTP {}", recipientEmail, response.getStatusCode());
            return true;
        } catch (HttpStatusCodeException e) {
            log.error("Brevo API error sending email to {}: HTTP {} - {}", recipientEmail, e.getStatusCode(), e.getResponseBodyAsString());
            return false;
        } catch (Exception e) {
            log.error("Failed to send price drop alert email to {} via Brevo: {}", recipientEmail, e.getMessage());
            return false;
        }
    }
}
