// The tables and SQL functions the browser may reach through /api. The database still
// checks grants and row-level security on every request.
export default {
  name: 'Stopover',
  tables: ['places', 'trips', 'profiles', 'lists', 'list_members', 'list_invites', 'reviews', 'checkins', 'messages', 'friend_invites',
    'blocks', 'reports', 'businesses', 'rv_profiles', 'propane_restrictions', 'push_subscriptions', 'notifications'],
  functions: [
    'accept_friend_invite', 'accept_invite', 'add_place_photo', 'admin_businesses', 'admin_exists', 'admin_feature_business',
    'admin_reports', 'admin_resolve_report', 'admin_review_business', 'admin_set_reply_hidden',
    'admin_set_review_hidden', 'admin_suspended', 'admin_test_alert', 'admin_unsuspend', 'blocked_people',
    'business_at', 'business_stats', 'delete_my_account', 'delete_place_photo', 'featured_businesses', 'friend_invite_info', 'friends_plans',
    'invite_info', 'list_members_named', 'mark_notifications_read', 'mark_read', 'my_account_status',
    'my_conversations', 'my_friends', 'place_photo', 'place_photo_list', 'place_reviews', 'presence_summaries', 'remove_friend', 'reply_to_review',
    'report_checkin', 'report_review', 'review_summaries', 'routing_alerts', 'routing_stats', 'save_push_subscription',
    'traveler', 'who_is_at',
  ],
}
