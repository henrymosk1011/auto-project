"""Customer facing quote PDF. Profit numbers are never printed."""

from io import BytesIO

from reportlab.lib import colors
from reportlab.lib.pagesizes import LETTER
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.lib.units import inch
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from .desking import money


def _rows_for(option: dict) -> list[list[str]]:
    r = option["result"]
    if option["deal_type"] == "lease":
        return [
            ["Monthly payment", money(option["monthly_payment"])],
            ["Term", f"{option['term']} months"],
            ["Annual mileage", f"{option['annual_miles']:,}"],
            ["Due at signing", money(option["due_at_signing"])],
            ["Lender", option["lender_name"]],
            ["Selling price (cap cost)", money(r["gross_cap_cost"])],
            ["Cap cost reduction", money(r["cap_reduction"])],
            ["Residual value", f"{money(r['residual_value'])} ({option['residual_pct']}%)"],
            ["Money factor", f"{option['money_factor']:.5f} (about {option['apr']}% APR)"],
            ["Monthly tax", money(r["monthly_tax"])],
            ["Total of payments", money(r["total_of_payments"])],
        ]
    if option["deal_type"] == "finance":
        return [
            ["Monthly payment", money(option["monthly_payment"])],
            ["Term", f"{option['term']} months"],
            ["APR", f"{option['apr']}%"],
            ["Down payment", money(option["due_at_signing"])],
            ["Lender", option["lender_name"]],
            ["Out the door price", money(r["out_the_door"])],
            ["Sales tax", money(r["sales_tax"])],
            ["Amount financed", money(r["amount_financed"])],
            ["Total interest", money(r["total_interest"])],
        ]
    return [
        ["Out the door price", money(r["out_the_door"])],
        ["Sales tax", money(r["sales_tax"])],
        ["Due at delivery", money(option["due_at_signing"])],
    ]


def render_quote_pdf(*, org_name: str, vehicle: str, customer: str, option: dict, disclaimer: str, quote_id: int) -> bytes:
    buf = BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=LETTER, leftMargin=0.8 * inch, rightMargin=0.8 * inch, topMargin=0.7 * inch)
    styles = getSampleStyleSheet()
    story = [
        Paragraph(f"<b>{_esc(org_name)}</b>", styles["Title"]),
        Paragraph(f"Quote #{quote_id}", styles["Normal"]),
        Spacer(1, 12),
        Paragraph(f"<b>{_esc(vehicle)}</b>", styles["Heading2"]),
    ]
    if customer:
        story.append(Paragraph(f"Prepared for {_esc(customer)}", styles["Normal"]))
    story.append(Spacer(1, 12))

    table = Table(_rows_for(option), colWidths=[2.8 * inch, 3.6 * inch])
    table.setStyle(
        TableStyle(
            [
                ("FONT", (0, 0), (-1, -1), "Helvetica", 11),
                ("FONT", (0, 0), (-1, 0), "Helvetica-Bold", 13),
                ("TEXTCOLOR", (0, 0), (-1, -1), colors.HexColor("#111827")),
                ("LINEBELOW", (0, 0), (-1, -1), 0.5, colors.HexColor("#e5e7eb")),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 7),
                ("TOPPADDING", (0, 0), (-1, -1), 7),
                ("ALIGN", (1, 0), (1, -1), "RIGHT"),
            ]
        )
    )
    story.append(table)
    if option.get("rebates"):
        story.append(Spacer(1, 12))
        story.append(Paragraph("<b>Rebates included</b>", styles["Normal"]))
        for rb in option["rebates"]:
            story.append(Paragraph(f"{_esc(rb['name'])}: {money(rb['amount'])}", styles["Normal"]))
    if disclaimer:
        story.append(Spacer(1, 18))
        story.append(Paragraph(f"<font size=9 color='#4b5563'>{_esc(disclaimer)}</font>", styles["Normal"]))
    doc.build(story)
    return buf.getvalue()


def _esc(s: str) -> str:
    return (s or "").replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
