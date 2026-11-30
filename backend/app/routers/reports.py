from datetime import date, datetime, timedelta, timezone

from fastapi import APIRouter, Depends, Response
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from ..db import get_db
from ..deps import current_user, get_owned
from ..models import Activity, Notification, Opportunity, Person, PipelineStage, Quote, User
from ..schemas import NotificationOut

router = APIRouter(tags=["reports"])


@router.get("/crm/reports")
def reports(
    start: date | None = None,
    end: date | None = None,
    user_id: int | None = None,
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    end = end or date.today()
    start = start or date(end.year, 1, 1)
    sold = select(Opportunity).where(Opportunity.org_id == user.org_id, Opportunity.sold_on.is_not(None), Opportunity.sold_on >= start, Opportunity.sold_on <= end)
    if user_id:
        sold = sold.where(Opportunity.assigned_user_id == user_id)
    deals = list(db.scalars(sold))

    def bucket(key_fn):
        out: dict[str, dict] = {}
        for o in deals:
            k = key_fn(o) or "Unknown"
            b = out.setdefault(k, {"deals": 0, "front_profit": 0.0, "broker_fee": 0.0})
            b["deals"] += 1
            b["front_profit"] += o.front_profit or 0
            b["broker_fee"] += o.broker_fee or 0
        for b in out.values():
            b["total_profit"] = round(b["front_profit"] + b["broker_fee"], 2)
            b["front_profit"] = round(b["front_profit"], 2)
            b["broker_fee"] = round(b["broker_fee"], 2)
        return out

    users = {u.id: u.full_name or u.email for u in db.scalars(select(User).where(User.org_id == user.org_id))}
    by_month = bucket(lambda o: o.sold_on.strftime("%Y-%m"))
    pipeline = db.execute(
        select(PipelineStage.name, PipelineStage.position, func.count(Opportunity.id))
        .outerjoin(Opportunity, Opportunity.stage_id == PipelineStage.id)
        .where(PipelineStage.org_id == user.org_id)
        .group_by(PipelineStage.id)
        .order_by(PipelineStage.position)
    ).all()
    total_profit = sum((o.front_profit or 0) + (o.broker_fee or 0) for o in deals)
    return {
        "range": {"start": start.isoformat(), "end": end.isoformat()},
        "totals": {
            "deals": len(deals),
            "profit": round(total_profit, 2),
            "avg_profit": round(total_profit / len(deals), 2) if deals else 0,
            "leases": sum(1 for o in deals if o.deal_type == "lease"),
            "finance": sum(1 for o in deals if o.deal_type == "finance"),
            "cash": sum(1 for o in deals if o.deal_type == "cash"),
        },
        "by_month": dict(sorted(by_month.items())),
        "by_user": bucket(lambda o: users.get(o.assigned_user_id)),
        "by_source": bucket(lambda o: o.source),
        "by_lender": bucket(lambda o: o.lender),
        "by_deal_type": bucket(lambda o: o.deal_type),
        "pipeline": [{"stage": name, "count": n} for name, _, n in pipeline],
    }


@router.get("/dashboard")
def dashboard(user: User = Depends(current_user), db: Session = Depends(get_db)):
    today = date.today()
    month_start = today.replace(day=1)
    now = datetime.now(timezone.utc)
    sold_month = db.scalars(
        select(Opportunity).where(Opportunity.org_id == user.org_id, Opportunity.sold_on >= month_start, Opportunity.sold_on <= today)
    ).all()
    open_tasks = db.scalars(
        select(Activity)
        .where(Activity.org_id == user.org_id, Activity.kind == "task", Activity.completed_at.is_(None))
        .where((Activity.user_id == user.id))
        .order_by(Activity.due_at.asc().nulls_last())
        .limit(10)
    ).all()
    return {
        "deals_this_month": len(sold_month),
        "profit_this_month": round(sum((o.front_profit or 0) + (o.broker_fee or 0) for o in sold_month), 2),
        "open_opportunities": db.scalar(
            select(func.count(Opportunity.id)).join(PipelineStage).where(Opportunity.org_id == user.org_id, PipelineStage.kind == "open")
        ),
        "quotes_this_week": db.scalar(
            select(func.count(Quote.id)).where(Quote.org_id == user.org_id, Quote.created_at >= now - timedelta(days=7))
        ),
        "people": db.scalar(select(func.count(Person.id)).where(Person.org_id == user.org_id)),
        "tasks": [
            {"id": t.id, "body": t.body, "due_at": t.due_at.isoformat() if t.due_at else None, "person_id": t.person_id, "overdue": bool(t.due_at and _aware(t.due_at) < now)}
            for t in open_tasks
        ],
    }


def _aware(dt: datetime) -> datetime:
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


# Notifications


def _sync_task_notifications(db: Session, user: User) -> None:
    """Create a notification for each of the user's tasks that came due and has none yet."""
    now = datetime.now(timezone.utc)
    due = db.scalars(
        select(Activity).where(Activity.org_id == user.org_id, Activity.user_id == user.id, Activity.kind == "task", Activity.completed_at.is_(None), Activity.due_at.is_not(None))
    )
    for t in due:
        if _aware(t.due_at) > now:
            continue
        link = f"/crm/people/{t.person_id}?task={t.id}"
        exists = db.scalar(select(Notification.id).where(Notification.user_id == user.id, Notification.link == link))
        if not exists:
            db.add(Notification(org_id=user.org_id, user_id=user.id, kind="task", title="Task due", body=t.body[:300], link=link))
    db.commit()


@router.get("/notifications")
def list_notifications(unread: bool = False, limit: int = 50, user: User = Depends(current_user), db: Session = Depends(get_db)):
    _sync_task_notifications(db, user)
    stmt = select(Notification).where(Notification.user_id == user.id)
    if unread:
        stmt = stmt.where(Notification.is_read.is_(False))
    rows = db.scalars(stmt.order_by(Notification.created_at.desc()).limit(min(limit, 200)))
    return {"items": [NotificationOut.model_validate(n).model_dump(mode="json") for n in rows]}


@router.get("/notifications/summary")
def notifications_summary(user: User = Depends(current_user), db: Session = Depends(get_db)):
    _sync_task_notifications(db, user)
    n = db.scalar(select(func.count(Notification.id)).where(Notification.user_id == user.id, Notification.is_read.is_(False)))
    return {"unread": n}


@router.post("/notifications/mark_read", status_code=204)
def mark_all_read(user: User = Depends(current_user), db: Session = Depends(get_db)):
    db.execute(update(Notification).where(Notification.user_id == user.id).values(is_read=True))
    db.commit()
    return Response(status_code=204)


@router.post("/notifications/{notification_id}/read", status_code=204)
def mark_read(notification_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    n = db.get(Notification, notification_id)
    if n and n.user_id == user.id:
        n.is_read = True
        db.commit()
    return Response(status_code=204)
