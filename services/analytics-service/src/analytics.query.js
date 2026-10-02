const RedirectEvent = require("./redirect-event.model");

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

const getAnalytics = async (shortCode, {
    model = RedirectEvent,
    now = new Date()
} = {}) => {
    const windowStart = new Date(now.getTime() - SEVEN_DAYS_MS);
    const [totalClicks, dailyCounts] = await Promise.all([
        model.countDocuments({ shortCode }),
        model.aggregate([
            {
                $match: {
                    shortCode,
                    timestamp: { $gte: windowStart, $lte: now }
                }
            },
            {
                $group: {
                    _id: {
                        $dateToString: {
                            format: "%Y-%m-%d",
                            date: "$timestamp",
                            timezone: "UTC"
                        }
                    },
                    clicks: { $sum: 1 }
                }
            },
            { $sort: { _id: 1 } }
        ])
    ]);

    const dailyClicks = dailyCounts.map(({ _id, clicks }) => ({
        date: _id,
        clicks
    }));

    return {
        shortCode,
        totalClicks,
        clicksLast7Days: dailyClicks.reduce((sum, day) => sum + day.clicks, 0),
        dailyClicks
    };
};

module.exports = { getAnalytics };
